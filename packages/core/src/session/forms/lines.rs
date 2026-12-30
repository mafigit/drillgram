//! The form of a line (J2, J37, J89): what it asks, what a kind picked in it changes at once and what it
//! saves, as apps/web's `session/lineFormMenu.ts` and `canvas/umlForm.ts` have it. A line that is a kind of
//! SysML, or one of UML beyond a class diagram's, or is made it, has fields that are not known here yet: it
//! is `unported`, by the name of its kind.

use serde_json::{Map, Value, json};

use super::super::Fault;
use super::super::edit::relationship;
use super::choices::choice;
use super::{STYLE, field, text_in};
use crate::js::trim;
use crate::model::{Connection, View, Workspace};
use crate::sysml::nearest_notation;
use crate::uml_data::{same_uml, tidy_uml_connection};

/// `RELATIONSHIP_KINDS` by their names (`RELATIONSHIP_LABEL`): first those of a class diagram, whose form
/// is known here.
const KINDS: [(&str, &str); 23] = [
    ("Association", "Association"),
    ("Aggregation", "Aggregation"),
    ("Composition", "Composition"),
    ("Generalization", "Generalization"),
    ("Realization", "Realization"),
    ("Dependency", "Dependency"),
    ("Include", "Include"),
    ("Extend", "Extend"),
    ("Transition", "Transition"),
    ("ControlFlow", "Control flow"),
    ("ObjectFlow", "Object flow"),
    ("Connector", "Connector"),
    ("AssemblyConnector", "Assembly connector"),
    ("DelegationConnector", "Delegation connector"),
    ("Manifestation", "Manifestation"),
    ("Deployment", "Deployment"),
    ("CommunicationPath", "Communication path"),
    ("Import", "Package import"),
    ("Access", "Package access"),
    ("Merge", "Package merge"),
    ("Link", "Link"),
    ("Extension", "Extension"),
    ("ProfileApplication", "Profile application"),
];
const KNOWN: usize = 6;

/// `SYSML_RELATIONSHIP_KINDS` by their names (`SYSML_RELATIONSHIP_LABEL`).
const SYSML_KINDS: [(&str, &str); 23] = [
    ("Specialization", "Specialization"),
    ("FeatureTyping", "Feature typing"),
    ("Subsetting", "Subsetting"),
    ("Redefinition", "Redefinition"),
    ("Dependency", "Dependency"),
    ("FeatureMembership", "Composite membership"),
    ("ConnectionUsage", "Connection"),
    ("InterfaceUsage", "Interface"),
    ("BindingConnectorAsUsage", "Binding"),
    ("FlowUsage", "Flow"),
    ("SuccessionFlowUsage", "Succession flow"),
    ("EndFeatureMembership", "Connection end"),
    ("Succession", "Succession"),
    ("Transition", "Transition"),
    ("Satisfy", "Satisfy"),
    ("Verify", "Verify"),
    ("Derivation", "Derivation"),
    ("Refinement", "Refinement"),
    ("Require", "Require"),
    ("Assume", "Assume"),
    ("Include", "Include"),
    ("AllocationUsage", "Allocation"),
    ("AllocationDefinition", "Allocation def"),
];

/// `NAVIGABILITY`.
const NAVIGABILITY: [(&str, &str); 3] = [
    ("", "Unsaid"),
    ("yes", "Navigable"),
    ("no", "Not navigable"),
];

const KIND: &str = "uml.kind";
const SYSML_KIND: &str = "sysml.kind";
/// The ends of a line with the one across, and what an empty multiplicity shows.
const ENDS: [(&str, &str, &str, &str); 2] = [
    ("source", "Source", "target", "1"),
    ("target", "Target", "source", "*"),
];

/// What an end of an association says, a text each (`EndsForm`).
#[derive(Default)]
struct End {
    multiplicity: String,
    role: String,
    /// `yes` an open arrow, `no` a cross, `''` unsaid.
    navigable: String,
}

impl End {
    /// `endsFormOf`, of one end.
    fn of(uml: Option<&Value>, end: &str) -> Self {
        let end = uml.map_or(&Value::Null, |uml| &uml[end]);
        let says = |part: &str| end[part].as_str().unwrap_or_default().to_string();
        let navigable = match end["navigable"].as_bool() {
            Some(true) => "yes",
            Some(false) => "no",
            None => "",
        };
        Self {
            multiplicity: says("multiplicity"),
            role: says("role"),
            navigable: navigable.to_string(),
        }
    }

    /// Its parts by their names, in the order the form has them.
    fn parts(&mut self) -> [(&'static str, &mut String); 3] {
        [
            ("multiplicity", &mut self.multiplicity),
            ("role", &mut self.role),
            ("navigable", &mut self.navigable),
        ]
    }

    /// The end as the model says it, with the diamond it keeps.
    fn said(&self, aggregation: Option<&Value>) -> Value {
        let mut end = json!({});
        if let Some(aggregation) = aggregation {
            end["aggregation"] = aggregation.clone();
        }
        for (part, typed) in [("multiplicity", &self.multiplicity), ("role", &self.role)] {
            if !trim(typed).is_empty() {
                end[part] = json!(trim(typed));
            }
        }
        if !self.navigable.is_empty() {
            end["navigable"] = json!(self.navigable == "yes");
        }
        end
    }
}

/// What the form of a line holds: what the line says, and over it what was typed.
struct LineForm {
    id: String,
    /// What it says as it is now.
    label_was: String,
    technology_was: String,
    uml: Option<Value>,
    label: String,
    technology: String,
    /// The two ends, and whether the form holds them: asked once they stay while another kind is tried.
    ends: [End; 2],
    has_ends: bool,
    /// UML and SysML are in use at the line, so that it is asked what it is there (J117, J140).
    in_uml: bool,
    in_sysml: bool,
    /// Its look or its view opens "Style".
    styled: bool,
}

/// The name of a kind; `None` for what is none.
fn name_in(kinds: &[(&'static str, &'static str)], kind: &str) -> Option<&'static str> {
    let found = kinds.iter().find(|(one, _)| *one == kind);
    found.map(|(_, label)| *label)
}

/// `relationshipKindOf`, of a kind whose form is known here; else its name.
fn kind_of(uml: Option<&Value>) -> Result<&'static str, &'static str> {
    let Some(uml) = uml else { return Ok("") };
    let metaclass = uml["metaclass"].as_str().unwrap_or_default();
    let kind = match (metaclass, uml["kind"].as_str()) {
        ("PackageImport", _) if uml["visibility"] == "private" => "Access",
        ("PackageImport", _) => "Import",
        ("PackageMerge", _) => "Merge",
        ("Connector", Some("assembly")) => "AssemblyConnector",
        ("Connector", Some("delegation")) => "DelegationConnector",
        ("Association", _) => {
            let diamond = |end: &str| uml[end]["aggregation"].as_str();
            match diamond("source").or_else(|| diamond("target")) {
                Some("composite") => "Composition",
                Some("shared") => "Aggregation",
                _ => metaclass,
            }
        }
        _ => metaclass,
    };
    known(kind).unwrap_or(Err("UML relationship"))
}

/// A kind of UML the form knows, or the name of one it does not know yet; `None` for what is none.
fn known(kind: &str) -> Option<Result<&'static str, &'static str>> {
    let at = KINDS.iter().position(|(one, _)| *one == kind)?;
    let (kind, label) = KINDS[at];
    Some(if at < KNOWN { Ok(kind) } else { Err(label) })
}

fn has_ends(kind: &str) -> bool {
    matches!(kind, "Association" | "Aggregation" | "Composition")
}

fn choices(kinds: &[(&str, &str)]) -> Vec<Value> {
    let all = kinds.iter();
    all.map(|(value, label)| choice(value, label, None))
        .collect()
}

/// The kinds a line can be, after the word for none.
fn kinds(none: &str, kinds: &[(&str, &str)]) -> Vec<Value> {
    [choices(&[("", none)]), choices(kinds)].concat()
}

fn unported(kind: &str) -> Fault {
    Fault::Unported(kind.to_string())
}

impl LineForm {
    /// `lineSaysNow`, and where it is asked.
    fn of(ws: &Workspace, view: &View, line: &Connection) -> Result<Self, Fault> {
        if let Some(sysml) = &line.sysml {
            let kind = sysml["metaclass"].as_str().unwrap_or_default();
            return Err(unported(name_in(&SYSML_KINDS, kind).unwrap_or(kind)));
        }
        kind_of(line.uml.as_ref()).map_err(unported)?;
        let drawn_in = nearest_notation(ws, view).unwrap_or_default();
        let (uml_view, sysml_view) = (drawn_in.starts_with("uml"), drawn_in.starts_with("sysml"));
        let objects = || {
            let all = ws.model.objects.iter();
            all.filter(|object| object.id == line.from || object.id == line.to)
        };
        let ends = ENDS.map(|(end, ..)| End::of(line.uml.as_ref(), end));
        let label = line.label.clone().unwrap_or_default();
        let technology = line.technology.clone().unwrap_or_default();
        Ok(Self {
            id: line.id.clone(),
            label_was: label.clone(),
            technology_was: technology.clone(),
            uml: line.uml.clone(),
            label,
            technology,
            ends,
            has_ends: false,
            in_uml: uml_view || line.uml.is_some() || objects().any(|object| object.uml.is_some()),
            in_sysml: sysml_view || objects().any(|object| object.sysml.is_some()),
            styled: line.colour.is_some() || line.line.is_some() || uml_view || sysml_view,
        })
    }

    /// What was typed over what it says. Its kinds are the line's own: they are saved as they are picked.
    fn typed(&mut self, form: &Map<String, Value>) {
        self.label = text_in(form, "label").unwrap_or_else(|| self.label.clone());
        self.technology = text_in(form, "technology").unwrap_or_else(|| self.technology.clone());
        for ((end, ..), says) in ENDS.iter().zip(&mut self.ends) {
            for (part, says) in says.parts() {
                if let Some(now) = text_in(form, &format!("uml.{end}.{part}")) {
                    *says = now;
                    self.has_ends = true;
                }
            }
        }
        // Asked once what it is, it is asked for as long as the form is open.
        self.in_uml |= form.contains_key(KIND);
        self.in_sysml |= form.contains_key(SYSML_KIND);
    }

    fn asked(ws: &Workspace, view: &View, asked: &Value) -> Result<Self, Fault> {
        let Some(id) = asked["line"].as_str() else {
            return Err(Fault::Refused("This is asked with line, its id.".into()));
        };
        let mut form = Self::of(ws, view, relationship(ws, id)?)?;
        if let Some(given) = asked["form"].as_object() {
            form.typed(given);
        }
        Ok(form)
    }

    fn kind(&self) -> &'static str {
        kind_of(self.uml.as_ref()).unwrap_or_default()
    }

    /// `umlOfKind`: the line as a kind of relationship, with the ends of the form. A new aggregation or
    /// composition has its diamond at the source; one is kept while the kind stays.
    fn uml_as(&self, kind: &str) -> Option<Value> {
        if kind.is_empty() {
            return None;
        }
        let same = self.kind() == kind;
        let mut said = json!({ "metaclass": if has_ends(kind) { "Association" } else { kind } });
        for ((end, ..), typed) in ENDS.iter().zip(&self.ends) {
            let was = self
                .uml
                .as_ref()
                .and_then(|uml| uml[end].get("aggregation"));
            said[end] = typed.said(was.filter(|_| same));
        }
        if !same && let Some(diamond) = diamond_of(kind) {
            said["source"]["aggregation"] = json!(diamond);
        }
        Some(said)
    }

    /// What each field says, by its id.
    fn held(&mut self) -> Map<String, Value> {
        let mut held = Map::new();
        held.insert("label".into(), json!(self.label));
        held.insert("technology".into(), json!(self.technology));
        if self.in_uml {
            held.insert(KIND.into(), json!(self.kind()));
        }
        // Ends that no field shows are kept too: another kind may ask for them.
        let mut ends = Map::new();
        for ((end, ..), says) in ENDS.iter().zip(&mut self.ends) {
            for (part, says) in says.parts() {
                self.has_ends |= !says.is_empty();
                ends.insert(format!("uml.{end}.{part}"), json!(says));
            }
        }
        if self.has_ends || has_ends(self.kind()) {
            held.extend(ends);
        }
        if self.in_sysml {
            held.insert(SYSML_KIND.into(), json!(""));
        }
        held
    }

    fn fields(&self) -> Vec<Value> {
        // A SysML line is named, as SysML names a connection; it has no technology (J176).
        let named = self.in_sysml && self.kind().is_empty() && self.technology.is_empty();
        let mut all = if named {
            let more = json!({ "hint": "e.g. fuelLine" });
            vec![field("label", "text", "Name", more)]
        } else {
            let what = json!({ "hint": "What for? e.g. Sends orders to" });
            let how = json!({ "hint": "How? e.g. HTTPS" });
            vec![
                field("label", "text", "Label", what),
                field("technology", "text", "Technology", how),
            ]
        };
        let kind = |id, label, choices| {
            let more = json!({ "choices": choices, "under": STYLE, "asks": "save" });
            field(id, "choice", label, more)
        };
        if self.in_uml {
            let offered = kinds("UML kind: none", &KINDS);
            all.push(kind(KIND, "UML relationship", offered));
            if has_ends(self.kind()) {
                all.extend(ENDS.iter().flat_map(end_fields));
            }
        }
        if self.in_sysml {
            let offered = kinds("None", &SYSML_KINDS);
            all.push(kind(SYSML_KIND, "SysML kind", offered));
        }
        all
    }

    /// `lineFormMenu`, with what each field says.
    fn told(&mut self) -> Value {
        // Open where a look or a kind was picked, and where the kind of a relationship comes first (#57).
        let open = self.styled || !self.kind().is_empty();
        json!({
            "form": self.held(),
            "fields": self.fields(),
            "open": if open { vec![STYLE] } else { vec![] },
        })
    }

    /// `lineSaved`.
    fn events(&self) -> Vec<Value> {
        let mut events = Vec::new();
        if trim(&self.label) != self.label_was || trim(&self.technology) != self.technology_was {
            events.push(json!({ "type": "connectionLabelled", "connection": self.id, "label": self.label, "technology": self.technology }));
        }
        // The ends, when they were changed in the form.
        let uml = self.uml_as(self.kind());
        let says = |uml: Option<&Value>| {
            ENDS.map(|(end, ..)| End::of(uml, end))
                .map(|end| (end.multiplicity, end.role, end.navigable))
        };
        if uml.is_some() && says(uml.as_ref()) != says(self.uml.as_ref()) {
            events.push(json!({ "type": "connectionTyped", "connection": self.id, "uml": uml }));
        }
        events
    }

    /// `lineKindPicked`: what it is in UML from now on, and the change, none where it is that already.
    fn picked(&mut self, kind: &str) -> Vec<Value> {
        let uml = self.uml_as(kind);
        let kept = tidy_uml_connection(uml.as_ref());
        if same_uml(kept.as_ref(), self.uml.as_ref()) {
            return Vec::new();
        }
        self.uml = kept;
        let mut event = json!({ "type": "connectionTyped", "connection": self.id });
        if let Some(uml) = uml {
            event["uml"] = uml;
        }
        vec![event]
    }
}

fn diamond_of(kind: &str) -> Option<&'static str> {
    match kind {
        "Composition" => Some("composite"),
        "Aggregation" => Some("shared"),
        _ => None,
    }
}

/// What an end of an association is asked: its multiplicity, its role, and whether it is reached from the other.
fn end_fields((end, called, other, hint): &(&str, &str, &str, &str)) -> [Value; 3] {
    let id = |part: &str| format!("uml.{end}.{part}");
    let navigable = choices(&NAVIGABILITY);
    [
        field(
            &id("multiplicity"),
            "text",
            &format!("{called} multiplicity"),
            json!({ "hint": hint, "title": format!("Multiplicity at the {end}"), "under": STYLE }),
        ),
        field(
            &id("role"),
            "text",
            &format!("{called} role"),
            json!({ "hint": "role", "title": format!("Role at the {end}"), "under": STYLE }),
        ),
        field(
            &id("navigable"),
            "choice",
            &format!("{called} navigability"),
            json!({ "title": format!("Can the {other} reach the {end}?"), "choices": navigable, "under": STYLE }),
        ),
    ]
}

/// `{line, form?}` → what the form asks: `{form, fields, open}`.
pub(in super::super) fn form(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    Ok(LineForm::asked(ws, view, asked)?.told())
}

/// `{line, form}` → `{events}`: what the form saves, none where nothing was changed. With the kind that was
/// `changed`, that pick alone, and the form as it is then: `{events, form, fields, open}`.
pub(in super::super) fn saved(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    let mut form = LineForm::asked(ws, view, asked)?;
    let Some(changed) = asked["changed"].as_str() else {
        return Ok(json!({ "events": form.events() }));
    };
    let kind = asked["form"][changed].as_str().unwrap_or_default();
    let none = |of: &str| Fault::Refused(format!("There is no kind of {of} relationship {kind}."));
    let events = match changed {
        KIND if kind.is_empty() => form.picked(kind),
        KIND => {
            known(kind).ok_or_else(|| none("UML"))?.map_err(unported)?;
            form.picked(kind)
        }
        // It is no kind of SysML yet: made one it has fields that are not known here.
        SYSML_KIND if kind.is_empty() => Vec::new(),
        SYSML_KIND => {
            let name = name_in(&SYSML_KINDS, kind).ok_or_else(|| none("SysML"))?;
            return Err(unported(name));
        }
        _ => {
            return Err(Fault::Refused(format!(
                "Only a kind that is picked is saved at once, not {changed}."
            )));
        }
    };
    let mut told = form.told();
    told["events"] = json!(events);
    Ok(told)
}
