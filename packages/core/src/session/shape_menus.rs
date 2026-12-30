//! What "Add shape" and "Change kind…" offer on the open view, for a native editor (#105), as apps/web
//! `session/shapeMenus.ts` has it: the libraries of shapes in their order with the one shown first and
//! those with a tab, what a search finds, and the kinds a box can become (J53, J76, J89, J117, J122),
//! each with what the tool `add_box` or `change_box_kind` takes for it. The clouds' libraries are made
//! of the app's icons, which a client gives once (`client.rs`).

use std::rc::Rc;

use serde_json::{Map, Value, json};

use super::Fault;
use super::box_menus::box_asked;
use super::client::{AppIcon, app_icons, want_app_icons, wanted};
use super::shape_table::{BOX, LIBRARIES, Library, Shape};
use crate::boxes::{BoxKind, ELEMENT_KINDS, is_sticky_note, kind_change_problem};
use crate::model::{ModelObject, View, Workspace};
use crate::sysml::nearest_notation;
use crate::uml::is_port;
use crate::{js, locale};

/// `CLOUDS`: the sets of the app's icons that are a cloud's, each a library, in this order.
const CLOUDS: [(&str, &str); 5] = [
    ("aws", "AWS"),
    ("azure", "Azure"),
    ("gcp", "Google Cloud"),
    ("k8s", "Kubernetes"),
    ("cloudflare", "Cloudflare"),
];
/// What code starts as unless a language was picked (`CODE_STARTS`).
const CODE_STARTS: &str = "Go struct";
/// So many of the libraries picked last stay on the tabs (`RECENT_TABS`).
const RECENT_TABS: usize = 3;
/// These two always have a tab.
const ALWAYS: [&str; 2] = ["Basic", "C4"];

/// `isModellingLibrary`: UML's or SysML's, offered after the others.
fn is_modelling(name: &str) -> bool {
    ["UML", "SysML"].iter().any(|language| {
        (name.strip_prefix(language)).is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
    })
}

/// `NOTATION_LIBRARY`: the library "Add shape" opens on for a view drawn in a notation (J89).
fn library_of(notation: &str) -> &'static str {
    match notation {
        "c4" => "C4",
        "umlState" => "UML state",
        "umlActivity" => "UML activity",
        "umlComponent" | "umlCompositeStructure" => "UML component",
        "umlDeployment" => "UML deployment",
        "umlProfile" => "UML profile",
        "umlInteractionOverview" => "UML interaction overview",
        "sysmlGeneral" | "sysmlInterconnection" | "sysmlSequence" => "SysML",
        "sysmlActionFlow" => "SysML action",
        "sysmlStateTransition" => "SysML state",
        _ => "UML",
    }
}

/// `iconLibraries`: a library per cloud, of the icons the app has for it, by their titles (J76).
fn cloud_libraries(icons: &[AppIcon]) -> impl Iterator<Item = Library<'_>> {
    CLOUDS.iter().map(move |(set, name)| {
        let mut own: Vec<&AppIcon> = (icons.iter())
            .filter(|icon| icon.set == *set && !icon.name.starts_with("aws-group-"))
            .collect();
        own.sort_by_cached_key(|icon| locale::order(&icon.title));
        let shapes = own.into_iter().map(|icon| Shape {
            label: &icon.title,
            about: name,
            licence: Some(&icon.licence),
            icon: Some(&icon.name),
            shape: Some("icon"),
            ..BOX
        });
        Library {
            name,
            about: format!("The icons of {name}, each large with its name under it"),
            shapes: shapes.collect(),
        }
    })
}

/// `shapeLibraries`: UML's and SysML's last, after the clouds'; those with nothing in them left out.
pub(super) fn libraries(icons: &[AppIcon]) -> Vec<Library<'_>> {
    let ours = |modelling: bool| {
        (LIBRARIES.iter())
            .filter(move |(name, ..)| is_modelling(name) == modelling)
            .map(|(name, about, shapes)| Library {
                name,
                about: about.to_string(),
                shapes: shapes.to_vec(),
            })
    };
    ours(false)
        .chain(cloud_libraries(icons))
        .chain(ours(true))
        .filter(|library| !library.shapes.is_empty())
        .collect()
}

/// `codeTechnology`: what a language's thing is called: "Go struct".
fn technology_of(shape: &Shape, construct: &str) -> String {
    format!("{} {construct}", shape.label)
}

impl Shape<'_> {
    /// The technology it starts with: a language's most usual thing.
    fn technology(&self) -> Option<String> {
        self.constructs.first().map(|c| technology_of(self, c))
    }

    fn told_about(&self) -> String {
        match self.licence {
            Some(licence) => format!("{} · {licence}", self.about),
            None => self.about.to_string(),
        }
    }

    /// The icon a box of it carries: an icon node's alone, a language's sign is its technology's.
    fn carried(&self) -> Option<&str> {
        self.icon.filter(|_| self.shape == Some("icon"))
    }

    /// The shape as a library has it, its `variants` where they are wanted.
    pub(super) fn told(&self, variants: bool) -> Map<String, Value> {
        let words = self
            .constructs
            .iter()
            .map(|word| json!({ "word": word, "technology": technology_of(self, word) }));
        let variants = variants && !self.constructs.is_empty();
        said([
            ("kind", Some(json!(self.kind))),
            ("label", Some(json!(self.label))),
            ("about", Some(json!(self.told_about()))),
            ("technology", self.technology().map(Value::from)),
            ("icon", self.icon.map(Value::from)),
            ("variants", variants.then(|| words.collect())),
            ("uml", self.uml.map(Value::from)),
            ("pseudostate", self.pseudostate.map(Value::from)),
            ("sysml", self.sysml.map(Value::from)),
            ("pin", self.pin.map(Value::from)),
            ("shape", self.shape.map(Value::from)),
        ])
    }

    /// `asVariant`: the shape as a thing of its language, "Rust trait".
    pub(super) fn told_as(&self, variant: &str) -> Map<String, Value> {
        let mut told = self.told(false);
        told["label"] = json!(variant);
        told["technology"] = json!(variant);
        told
    }

    /// The thing of its language that is called this.
    pub(super) fn variant(&self, name: &str) -> Option<String> {
        let mut variants = self.constructs.iter().map(|c| technology_of(self, c));
        variants.find(|variant| variant == name)
    }

    /// `newBox`: what `add_box` takes for it beside a name; `technology`: of the variant found.
    pub(super) fn add(&self, technology: Option<String>) -> Value {
        let starts = technology.or_else(|| self.technology());
        let starts = starts.or_else(|| (self.kind == "code").then(|| CODE_STARTS.into()));
        let uml = self.uml.map(|metaclass| {
            Value::Object(said([
                ("metaclass", Some(json!(metaclass))),
                ("kind", self.pseudostate.map(Value::from)),
                // A new profile is applied to the workspace (UML 15/15).
                ("applied", (metaclass == "Profile").then_some(json!(true))),
            ]))
        });
        let sysml = self.sysml.map(|metaclass| {
            Value::Object(said([
                ("metaclass", Some(json!(metaclass))),
                ("direction", self.pin.map(Value::from)),
                ("isParameter", self.pin.map(|_| json!(true))),
            ]))
        });
        Value::Object(said([
            ("kind", Some(json!(self.kind))),
            ("technology", starts.map(Value::from)),
            ("shape", self.shape.map(Value::from)),
            ("icons", self.carried().map(|icon| json!([icon]))),
            ("uml", uml),
            ("sysml", sysml),
        ]))
    }

    /// `changedTo`: what `change_box_kind` takes for it beside the box.
    fn to(&self) -> Value {
        let uml = self.uml.map(|metaclass| {
            Value::Object(said([
                ("metaclass", Some(json!(metaclass))),
                ("kind", self.pseudostate.map(Value::from)),
            ]))
        });
        Value::Object(said([
            ("kind", Some(json!(self.kind))),
            ("shape", self.shape.map(Value::from)),
            ("uml", uml),
            ("sysml", self.sysml.map(|m| json!({ "metaclass": m }))),
            ("technology", self.technology().map(Value::from)),
            ("icon", self.carried().map(Value::from)),
        ]))
    }

    /// `kindChangeProblem` of a box and this shape.
    fn problem(&self, ws: &Workspace, id: &str) -> Result<Option<String>, Fault> {
        let value = |text: Option<&str>| text.map(Value::from);
        let (kind, shape) = (value(Some(self.kind)), value(self.shape));
        let (uml, pseudostate) = (value(self.uml), value(self.pseudostate));
        let (sysml, icon) = (value(self.sysml), value(self.carried()));
        let technology = self.technology().map(Value::from);
        let to = BoxKind {
            kind: kind.as_ref(),
            shape: shape.as_ref(),
            pseudostate: pseudostate.as_ref(),
            technology: technology.as_ref(),
            icon: icon.as_ref(),
            uml: uml.as_ref(),
            sysml: sysml.as_ref(),
        };
        Ok(kind_change_problem(ws, id, &to)?)
    }

    /// `isKindOf`: whether a box is what this shape makes.
    fn is_of(&self, found: &ModelObject) -> bool {
        let said = |data: &Option<Value>, key: &str| {
            let value = data.as_ref().and_then(|d| d.get(key));
            value.and_then(Value::as_str).map(str::to_string)
        };
        if found.kind != self.kind
            || found.shape.as_deref() != self.shape
            || said(&found.uml, "metaclass").as_deref() != self.uml
            || said(&found.uml, "kind").as_deref() != self.pseudostate
            || said(&found.sysml, "metaclass").as_deref() != self.sysml
        {
            return false;
        }
        if let Some(pin) = self.pin {
            let sysml = found.sysml.as_ref();
            return sysml.is_some_and(|s| s["isParameter"] == true && s["direction"] == pin);
        }
        if self.shape == Some("icon") {
            return found.icons.iter().flatten().next().map(String::as_str) == self.icon;
        }
        if self.kind != "code" {
            return true;
        }
        let technology = found.technology.as_deref().unwrap_or("");
        let in_language = |shape: &Shape| {
            (technology.strip_prefix(shape.label)).and_then(|rest| rest.strip_prefix(' '))
        };
        if self.constructs.is_empty() {
            // Any other language: none of the library's.
            let mut known = LIBRARIES.iter().flat_map(|(_, _, shapes)| shapes.iter());
            return !known.any(|s| !s.constructs.is_empty() && in_language(s).is_some());
        }
        in_language(self).is_some_and(|word| self.constructs.contains(&word))
    }
}

/// The fields that are there, in this order.
pub(super) fn said<const N: usize>(fields: [(&str, Option<Value>); N]) -> Map<String, Value> {
    (fields.into_iter())
        .filter_map(|(key, value)| value.map(|value| (key.to_string(), value)))
        .collect()
}

/// The app's icons, or that they are wanted.
pub(super) fn icons_given() -> Result<Rc<Vec<AppIcon>>, Fault> {
    wanted(app_icons(), want_app_icons())
}

/// The names a client gives under a key.
fn names<'a>(asked: &'a Value, key: &str) -> Vec<&'a str> {
    let list = asked[key].as_array().into_iter().flatten();
    list.filter_map(Value::as_str).collect()
}

/// `shapeMenu` with `shapeTabs`: every library, the one shown first and those with a tab.
pub(super) fn shapes(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    let icons = icons_given()?;
    let libraries = libraries(&icons);
    let notation = nearest_notation(ws, view);
    let (recent, here) = (names(asked, "recent"), names(asked, "here"));
    let last = asked["last"].as_str().or(recent.first().copied());
    // UML's and SysML's have no tab on a C4 view, nor open there, unless picked since it was opened.
    let in_use = |name: &str| !is_modelling(name) || notation != Some("c4") || here.contains(&name);
    let own = notation.map(library_of);
    let wanted = own.filter(|_| here.is_empty());
    let wanted = wanted.or(last.filter(|name| in_use(name)));
    let first = (libraries
        .iter()
        .find(|library| Some(library.name) == wanted))
    .or(libraries.first())
    .map_or("", |library| library.name);
    let mut kept: Vec<&str> = Vec::new();
    for name in recent {
        if kept.len() < RECENT_TABS && !kept.contains(&name) {
            kept.push(name);
        }
    }
    kept.retain(|name| in_use(name));
    let near = |name: &str| {
        ALWAYS.contains(&name) || name == first || kept.contains(&name) || Some(name) == own
    };
    let tabs = libraries.iter().map(|library| library.name);
    let tabs: Vec<&str> = tabs.filter(|name| near(name)).collect();
    let offered = |library: &Library| {
        let shapes = library.shapes.iter().map(|shape| {
            let mut told = shape.told(true);
            told.insert("says".into(), json!(format!("Add {}", shape.label)));
            told.insert("add".into(), shape.add(None));
            Value::Object(told)
        });
        json!({
            "name": library.name,
            "about": library.about,
            "shapes": shapes.collect::<Vec<Value>>(),
        })
    };
    Ok(json!({
        "libraries": libraries.iter().map(offered).collect::<Vec<Value>>(),
        "first": first,
        "tabs": tabs,
        "words": {
            "title": "Shapes",
            "search": "Search shapes",
            "more": "More libraries",
            "none": "No shape found.",
        },
    }))
}

/// `shapesFound` (`searchShapes`): the shapes that have every word in their name, in what they are for
/// or in their library's name, those found by their name first. One found by a thing of its language
/// alone ("trait") comes as that.
pub(super) fn shapes_found(asked: &Value) -> Result<Value, Fault> {
    let Some(query) = asked["query"].as_str() else {
        return Err(Fault::Refused(
            "This is asked with query, what is searched.".into(),
        ));
    };
    let icons = icons_given()?;
    let query = js::lower(query);
    let words: Vec<&str> = (query.split(js::is_space))
        .filter(|word| !word.is_empty())
        .collect();
    let has = |text: String| {
        let text = js::lower(&text);
        words.iter().all(|word| text.contains(word))
    };
    let (mut by_name, mut others) = (Vec::new(), Vec::new());
    let mut found = |shape: &Shape, library: &str, variant: Option<String>| {
        let label = variant.clone().unwrap_or_else(|| shape.label.to_string());
        let mut told = match &variant {
            Some(variant) => shape.told_as(variant),
            None => shape.told(false),
        };
        told.insert("library".into(), json!(library));
        // The clouds share names with each other and with ours: one of theirs says whose it is.
        let says = match shape.carried() {
            Some(_) => format!("Add {label} ({library})"),
            None => format!("Add {label}"),
        };
        told.insert("says".into(), json!(says));
        told.insert("add".into(), shape.add(variant));
        let list = if has(label) {
            &mut by_name
        } else {
            &mut others
        };
        list.push(Value::Object(told));
    };
    if !words.is_empty() {
        for library in libraries(&icons) {
            let name = library.name;
            for shape in &library.shapes {
                if has(format!("{} {name}", shape.label)) {
                    found(shape, name, None);
                    continue;
                }
                let mut any = false;
                for word in shape.constructs {
                    if has(format!("{} {word} {name}", shape.label)) {
                        found(shape, name, Some(technology_of(shape, word)));
                        any = true;
                    }
                }
                if !any && has(format!("{} {} {name}", shape.label, shape.told_about())) {
                    found(shape, name, None);
                }
            }
        }
    }
    by_name.append(&mut others);
    Ok(json!({ "shapes": by_name }))
}

/// `keyMenu`: what the key asks where an entry's meaning is written (J92): `about`, what C4 means by a
/// kind, by the entry's id, and what it `asks` for any other. The words are the library's.
pub(super) fn key() -> Value {
    let c4 = (LIBRARIES.iter()).filter(|(name, _, _)| *name == "C4");
    let c4: Vec<&Shape> = c4.flat_map(|(_, _, shapes)| shapes.iter()).collect();
    let about: Map<String, Value> = (ELEMENT_KINDS.iter())
        .filter(|kind| **kind != "box")
        .filter_map(|kind| {
            let words = match *kind {
                // Its library has its languages, none of them the kind itself.
                "code" => "A piece of code: a class, an interface, a function, a table",
                kind => c4.iter().find(|one| one.kind == kind)?.about,
            };
            Some((format!("kind:{kind}"), json!(words)))
        })
        .collect();
    json!({ "about": about, "asks": "What it means" })
}

/// `kindMenu`: the kinds of the libraries the workspace uses, by library, with what the box is now and
/// why it cannot become one; `null` for a sticky note and a port.
pub(super) fn kinds(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    let found = box_asked(ws, asked)?;
    if is_sticky_note(Some(found)) || is_port(Some(found)) {
        return Ok(Value::Null);
    }
    // A cloud's kinds only when an icon is on a box: its library is the large icon library.
    let has_icon = (ws.model.objects.iter()).any(|o| o.shape.as_deref() == Some("icon"));
    let icons = if has_icon {
        icons_given()?
    } else {
        Rc::default()
    };
    // `kindLibraries`: Basic and C4, the notation's, and the first that has each box's kind.
    let mut libraries = libraries(&icons);
    let mut used: Vec<&str> = ALWAYS.to_vec();
    used.extend(nearest_notation(ws, view).map(library_of));
    for one in &ws.model.objects {
        let from = libraries
            .iter()
            .find(|library| library.shapes.iter().any(|s| s.is_of(one)));
        if let Some(library) = from
            && !used.contains(&library.name)
        {
            used.push(library.name);
        }
    }
    libraries.retain(|library| used.contains(&library.name));
    let mut groups = Vec::new();
    for library in &libraries {
        let mut shapes = Vec::new();
        // A pin is made in "Add shape" or its form, not by a change of kind (#103).
        for shape in library.shapes.iter().filter(|shape| shape.pin.is_none()) {
            let now = found.svg.is_none() && shape.is_of(found);
            let problem = if now {
                None
            } else {
                shape.problem(ws, &found.id)?
            };
            let mut told = shape.told(true);
            told.extend(said([
                (
                    "says",
                    Some(json!(format!("{} ({})", shape.label, library.name))),
                ),
                ("now", Some(json!(now))),
                ("problem", problem.map(Value::from)),
                ("to", Some(shape.to())),
            ]));
            shapes.push(Value::Object(told));
        }
        groups.push(json!({ "name": library.name, "shapes": shapes }));
    }
    // A box kept as drawn (J181) is no kind of ours yet.
    let (title, says) = if found.svg.is_some() {
        (
            format!("Convert \"{}\" to a Drillgram shape", found.name),
            "Pick the shape it is. It keeps its name, place and lines, and is drawn as that shape from then on; undo takes it back to the drawing.",
        )
    } else {
        (
            format!("Change the kind of \"{}\"", found.name),
            "Pick what it is. It keeps its name, parts and lines; what the new kind cannot carry goes, and undo takes it back.",
        )
    };
    Ok(json!({
        "title": title,
        "says": says,
        "groups": groups,
        "words": {
            "search": "Find a kind",
            "list": "Kinds",
            "now": "Now",
            "none": "No kind found.",
        },
    }))
}
