//! The form of a line (J2, J37, J89): what it asks, what a kind picked in it changes at once and what it
//! saves, as apps/web's `session/lineFormMenu.ts` and `canvas/umlForm.ts` have it. What a kind says beside
//! its label and its ends is in `line_parts.rs`.

use serde_json::{Map, Value, json};

use super::super::Fault;
use super::super::box_menus::line_adds;
use super::super::edit::relationship;
use super::choices::choice;
use super::line_parts::{self, Parts, Place, metaclass};
use super::{STYLE, field, text_in};
use crate::js::trim;
use crate::model::{Connection, View, Workspace};
use crate::sysml::nearest_notation;
use crate::sysml_data::{is_behaviour_line, tidy_connection};
use crate::uml_data::{connection_parts, same_uml, tidy_uml_connection};

/// `RELATIONSHIP_KINDS` by their names (`RELATIONSHIP_LABEL`).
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
    sysml: Option<Value>,
    label: String,
    technology: String,
    /// The two ends, and whether the form holds them: asked once they stay while another kind is tried.
    ends: [End; 2],
    has_ends: bool,
    /// What else it says, each in a field of its own.
    parts: Parts,
    /// UML and SysML are in use at the line, so that it is asked what it is there (J117, J140).
    in_uml: bool,
    in_sysml: bool,
    /// Its look or its view opens "Style".
    styled: bool,
}

/// A kind by its name; `None` for what is none.
fn known(kinds: &[(&'static str, &'static str)], kind: &str) -> Option<&'static str> {
    let found = kinds.iter().find(|(one, _)| *one == kind);
    found.map(|(kind, _)| *kind)
}

/// `relationshipKindOf`: what kind of relationship it is in UML, `''` for none.
fn kind_of(uml: Option<&Value>) -> &'static str {
    let Some(uml) = uml else { return "" };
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
    known(&KINDS, kind).unwrap_or_default()
}

fn has_ends(kind: &str) -> bool {
    matches!(
        kind,
        "Association" | "Aggregation" | "Composition" | "CommunicationPath" | "Link"
    )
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

impl LineForm {
    /// `lineSaysNow`, and where it is asked.
    fn of(ws: &Workspace, view: &View, line: &Connection) -> Self {
        let drawn_in = nearest_notation(ws, view).unwrap_or_default();
        let (uml_view, sysml_view) = (drawn_in.starts_with("uml"), drawn_in.starts_with("sysml"));
        let objects = || {
            let all = ws.model.objects.iter();
            all.filter(|object| object.id == line.from || object.id == line.to)
        };
        let ends = ENDS.map(|(end, ..)| End::of(line.uml.as_ref(), end));
        let label = line.label.clone().unwrap_or_default();
        let technology = line.technology.clone().unwrap_or_default();
        Self {
            id: line.id.clone(),
            label_was: label.clone(),
            technology_was: technology.clone(),
            uml: line.uml.clone(),
            sysml: line.sysml.clone(),
            label,
            technology,
            ends,
            has_ends: false,
            parts: Parts::of(line.uml.as_ref(), line.sysml.as_ref()),
            in_uml: uml_view || line.uml.is_some() || objects().any(|object| object.uml.is_some()),
            in_sysml: sysml_view
                || line.sysml.is_some()
                || objects().any(|object| object.sysml.is_some()),
            styled: line.colour.is_some() || line.line.is_some() || uml_view || sysml_view,
        }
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
        self.parts.typed(form);
        // Asked once what it is, it is asked for as long as the form is open.
        self.in_uml |= form.contains_key(KIND);
        self.in_sysml |= form.contains_key(SYSML_KIND);
    }

    fn asked(ws: &Workspace, view: &View, asked: &Value) -> Result<Self, Fault> {
        let Some(id) = asked["line"].as_str() else {
            return Err(Fault::Refused("This is asked with line, its id.".into()));
        };
        let mut form = Self::of(ws, view, relationship(ws, id)?);
        if let Some(given) = asked["form"].as_object() {
            form.typed(given);
        }
        Ok(form)
    }

    fn kind(&self) -> &'static str {
        kind_of(self.uml.as_ref())
    }

    /// What it is in SysML, by its metaclass.
    fn sysml_kind(&self) -> &str {
        metaclass(self.sysml.as_ref()).unwrap_or_default()
    }

    /// A SysML succession or transition, which says its parts instead of a label (SysML 6/10).
    fn behaves(&self) -> bool {
        self.uml.is_none() && is_behaviour_line(metaclass(self.sysml.as_ref()))
    }

    /// `umlOfKind`: the line as a kind of relationship, with the ends of the form. A new aggregation or
    /// composition has its diamond at the source; one is kept while the kind stays.
    fn uml_as(&self, kind: &str) -> Option<Value> {
        let metaclass = match kind {
            "" => return None,
            "Import" => return Some(json!({ "metaclass": "PackageImport" })),
            "Access" => {
                return Some(json!({ "metaclass": "PackageImport", "visibility": "private" }));
            }
            "Merge" => return Some(json!({ "metaclass": "PackageMerge" })),
            "Aggregation" | "Composition" => "Association",
            "AssemblyConnector" | "DelegationConnector" => "Connector",
            _ => kind,
        };
        // What has no ends is its parts, each kept as its metaclass keeps it.
        if connection_parts(metaclass).is_some_and(|parts| !parts.contains(&"source")) {
            return tidy_uml_connection(Some(&self.parts.made(metaclass)));
        }
        let same = self.kind() == kind;
        let mut said = json!({ "metaclass": metaclass });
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
        let own = match kind {
            "AssemblyConnector" => Some(("kind", "assembly")),
            "DelegationConnector" => Some(("kind", "delegation")),
            "Extend" => (self.parts.text("uml.extensionPoint")).map(|at| ("extensionPoint", at)),
            "Link" => (self.parts.text("uml.association")).map(|of| ("association", of)),
            _ => None,
        };
        if let Some((part, says)) = own {
            said[part] = json!(says);
        }
        Some(said)
    }

    /// What each field says, by its id.
    fn held(&mut self) -> Map<String, Value> {
        let asked = self.fields();
        self.parts.hold(&asked);
        let mut held = Map::new();
        held.insert("label".into(), json!(self.label));
        held.insert("technology".into(), json!(self.technology));
        held.extend(self.parts.held(Place::First));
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
        held.extend(self.parts.held(Place::Uml));
        if self.in_sysml {
            held.insert(SYSML_KIND.into(), json!(self.sysml_kind()));
        }
        held.extend(self.parts.held(Place::Sysml));
        held
    }

    /// `says`: its label and its technology, or the parts that are its label (J105, SysML 6/10).
    fn says(&self) -> Vec<Value> {
        match (self.kind(), self.sysml_kind()) {
            ("Transition", _) | ("", "Transition") => return line_parts::transition(),
            ("", "Succession") => return line_parts::succession(),
            _ => {}
        }
        // A SysML line is named, as SysML names a connection; it has no technology (J176).
        if self.in_sysml && self.kind().is_empty() && self.technology.is_empty() {
            let more = json!({ "hint": "e.g. fuelLine" });
            return vec![field("label", "text", "Name", more)];
        }
        let what = json!({ "hint": "What for? e.g. Sends orders to" });
        let how = json!({ "hint": "How? e.g. HTTPS" });
        vec![
            field("label", "text", "Label", what),
            field("technology", "text", "Technology", how),
        ]
    }

    fn fields(&self) -> Vec<Value> {
        let mut all = self.says();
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
            all.extend(line_parts::of_uml(self.kind()));
        }
        if self.in_sysml {
            let offered = kinds("None", &SYSML_KINDS);
            all.push(kind(SYSML_KIND, "SysML kind", offered));
            all.extend(line_parts::of_sysml(metaclass(self.sysml.as_ref())));
        }
        all
    }

    /// `lineFormMenu`, with what each field says, and `lineAdds`.
    fn told(&mut self, locked: bool) -> Value {
        // Open where a look or a kind was picked, and where the kind of a relationship comes first (#57).
        let open = self.styled || !self.kind().is_empty() || self.sysml.is_some();
        json!({
            "form": self.held(),
            "fields": self.fields(),
            "open": if open { vec![STYLE] } else { vec![] },
            "adds": line_adds(&self.id, self.in_uml, locked),
        })
    }

    /// `lineSaved`.
    fn events(&self) -> Vec<Value> {
        let sysml_typed = |sysml: Value| json!({ "type": "connectionTyped", "connection": self.id, "sysml": sysml });
        if let Some(sysml) = self.sysml.as_ref().filter(|_| self.behaves()) {
            let after = tidy_connection(Some(&self.parts.made(self.sysml_kind())));
            let after = after.filter(|after| !same_uml(Some(after), Some(sysml)));
            return after.into_iter().map(sysml_typed).collect();
        }
        let mut events = Vec::new();
        // A transition's line says its parts (J105): they are its label.
        if self.kind() != "Transition"
            && (trim(&self.label) != self.label_was
                || trim(&self.technology) != self.technology_was)
        {
            events.push(json!({ "type": "connectionLabelled", "connection": self.id, "label": self.label, "technology": self.technology }));
        }
        // Its ends and its parts, when they were changed in the form.
        let uml = self.uml_as(self.kind());
        let ends = |uml: Option<&Value>| {
            ENDS.map(|(end, ..)| End::of(uml, end))
                .map(|end| (end.multiplicity, end.role, end.navigable))
        };
        let (now, was) = (uml.as_ref(), self.uml.as_ref());
        if uml.is_some()
            && (ends(now) != ends(was)
                || Parts::of(now, None).in_uml() != Parts::of(was, None).in_uml())
        {
            events.push(json!({ "type": "connectionTyped", "connection": self.id, "uml": uml }));
        }
        // What a SysML line says so (J143).
        if let Some(sysml) = &self.sysml
            && !line_parts::of_sysml(metaclass(Some(sysml))).is_empty()
        {
            let after = self.parts.in_sysml(sysml);
            if !same_uml(Some(&after), Some(sysml)) {
                events.push(sysml_typed(after));
            }
        }
        events
    }

    /// `lineKindPicked`: what it is in UML from now on, and the change, none where it is that already.
    fn picked(&mut self, kind: &str) -> Vec<Value> {
        if kind == "Transition" {
            self.parts.read_label(&self.label, false);
        }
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

    /// `lineSysmlKindPicked`: what it is in SysML so; what it is in UML stays.
    fn sysml_picked(&mut self, kind: &str) -> Vec<Value> {
        let sysml = if is_behaviour_line(Some(kind)) {
            // A succession says its guard alone (SysML 6/10).
            self.parts.read_label(&self.label, kind == "Succession");
            tidy_connection(Some(&self.parts.made(kind)))
        } else {
            (!kind.is_empty()).then(|| json!({ "metaclass": kind }))
        };
        if same_uml(sysml.as_ref(), self.sysml.as_ref()) {
            return Vec::new();
        }
        self.sysml = sysml;
        vec![json!({ "type": "connectionTyped", "connection": self.id, "sysml": self.sysml })]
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

/// `{line, form?}` → what the form asks and offers: `{form, fields, open, adds}`.
pub(in super::super) fn form(
    ws: &Workspace,
    view: &View,
    asked: &Value,
    locked: bool,
) -> Result<Value, Fault> {
    Ok(LineForm::asked(ws, view, asked)?.told(locked))
}

/// `{line, form}` → `{events}`: what the form saves, none where nothing was changed. With the kind that was
/// `changed`, that pick alone, and the form as it is then: `{events, form, fields, open, adds}`.
pub(in super::super) fn saved(
    ws: &Workspace,
    view: &View,
    asked: &Value,
    locked: bool,
) -> Result<Value, Fault> {
    let mut form = LineForm::asked(ws, view, asked)?;
    let Some(changed) = asked["changed"].as_str() else {
        return Ok(json!({ "events": form.events() }));
    };
    let kind = asked["form"][changed].as_str().unwrap_or_default();
    let one_of = |kinds, of: &str| match known(kinds, kind) {
        None if !kind.is_empty() => Err(Fault::Refused(format!(
            "There is no kind of {of} relationship {kind}."
        ))),
        kind => Ok(kind.unwrap_or_default()),
    };
    let events = match changed {
        KIND => form.picked(one_of(&KINDS, "UML")?),
        SYSML_KIND => form.sysml_picked(one_of(&SYSML_KINDS, "SysML")?),
        _ => {
            return Err(Fault::Refused(format!(
                "Only a kind that is picked is saved at once, not {changed}."
            )));
        }
    };
    let mut told = form.told(locked);
    told["events"] = json!(events);
    Ok(told)
}
