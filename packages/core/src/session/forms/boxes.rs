//! The form of a box (J127, J46, J56, J69, J84, J99): what it asks and what it saves, as apps/web's
//! `session/boxFormMenu.ts` and `canvas/boxForm.ts` have it. A box in UML (J89) has the fields of `uml.rs`, one
//! in SysML (J140) those of `sysml.rs`.

use serde_json::{Map, Value, json};

use super::super::box_menus::box_asked;
use super::super::constraints::{constrains_box, constrains_line};
use super::super::edit::{Wanted, add_box_event, edit_box_event, event, port_owner};
use super::super::read::Stereotype;
use super::super::{Fault, Opened, Session, refused};
use super::choices::{
    code_of, code_technology, construct_choices, constructs, languages, shapes, sysml_kinds,
    sysml_name, uml_kinds,
};
use super::sysml::{SysmlForm, fields as sysml_fields, flags, outline};
use super::uml::{self, UmlForm};
use super::{STYLE, field, text_in};
use crate::boxes::object;
use crate::deleting::{KindDetails, kind_details};
use crate::inherited::{inherited_change_problem, inherited_from, is_inherited};
use crate::js::trim;
use crate::model::{ModelObject, View, Workspace};
use crate::scene::cards::linked_from;
use crate::scene::frames::kind_label;
use crate::sysml::nearest_notation;
use crate::text::Measure;

/// `CODE_STARTS`: what code starts as unless a language was picked.
const CODE_STARTS: &str = "Go struct";
const NOTHING: &str = "A form is of a box or of a kind.";
const UNNAMED: &str = "Give it a name.";

/// What the form of a box holds: what the box says, or a new one starts with, and over it what was typed.
struct BoxForm {
    /// The box it is of; none for a new one.
    of: Option<String>,
    kind: String,
    takes: KindDetails,
    name: String,
    description: String,
    technology: String,
    /// Code's language and what it is there: together its technology.
    code: (String, String),
    instances: String,
    external: bool,
    shape: String,
    columns: Vec<Value>,
    /// The columns are among what the form holds: of a table, and of what was one in this form.
    rows: bool,
    /// What it is in UML and SysML, where the form asks for it.
    uml: Option<String>,
    sysml: Option<String>,
    /// What it says in each, as the box has it and as its fields hold it.
    sysml_was: Option<Value>,
    features: SysmlForm,
    uml_was: Option<Value>,
    members: UmlForm,
    /// The stereotypes of the workspace's profiles, for what is in UML.
    stereotypes: Vec<(Stereotype, bool)>,
    /// The workspaces it is gathered from (J99), by name.
    linked: Option<String>,
    icons: Option<Value>,
    /// "Add constraint" opened it (J113, #42): its OCL is asked for whatever else it is made.
    constrains: bool,
    /// "Add port" opened it (J109): its name is asked for so.
    is_port: bool,
}

/// What a box is in UML or SysML; `''` for nothing.
fn metaclass_of(said: Option<&Value>) -> String {
    let kind = said.and_then(|said| said["metaclass"].as_str());
    kind.unwrap_or_default().to_string()
}

impl BoxForm {
    fn started(ws: &Workspace, view: &View, asked: &Value) -> Result<Self, Fault> {
        let mut form = if asked["box"].is_string() {
            Self::of_box(box_asked(ws, asked)?)
        } else {
            Self::of_new(&asked["new"])?
        };
        // UML and SysML only where they are in use, or for a box that is it already (J117, J140).
        let drawn_in = nearest_notation(ws, view).unwrap_or_default();
        let shown = |kind: String, language| {
            (!kind.is_empty() || drawn_in.starts_with(language)).then_some(kind)
        };
        form.uml = shown(form.uml.take().unwrap_or_default(), "uml");
        form.sysml = shown(form.sysml.take().unwrap_or_default(), "sysml");
        Ok(form)
    }

    /// `boxDetailsOf`.
    fn of_box(object: &ModelObject) -> Self {
        let columns = object.columns.iter().flatten().map(|column| {
            json!({
                "name": column.name,
                "type": column.column_type.as_deref().unwrap_or(""),
                "key": column.key.as_deref().unwrap_or(""),
            })
        });
        Self {
            of: Some(object.id.clone()),
            name: object.name.clone(),
            description: object.description.clone().unwrap_or_default(),
            instances: object.instances.clone().unwrap_or_default(),
            external: object.external == Some(true),
            columns: columns.collect(),
            uml: Some(metaclass_of(object.uml.as_ref())),
            sysml: Some(metaclass_of(object.sysml.as_ref())),
            sysml_was: object.sysml.clone(),
            features: SysmlForm::of(object.sysml.as_ref()),
            uml_was: object.uml.clone(),
            members: UmlForm::of(object.uml.as_ref()),
            linked: linked_from(object),
            ..Self::plain(
                &object.kind,
                object.technology.as_deref().unwrap_or(""),
                object.shape.as_deref().unwrap_or(""),
            )
        }
    }

    /// `boxFormOf`, of what `add` in the answer `shapes` says of a shape.
    fn of_new(new: &Value) -> Result<Self, Fault> {
        let Some(kind) = new["kind"].as_str() else {
            return Err(Fault::Refused(NOTHING.into()));
        };
        if kind_label(kind).is_none() {
            return Err(Fault::Refused(format!("There is no kind of box {kind}.")));
        }
        let technology = match new["technology"].as_str().unwrap_or("") {
            "" if kind == "code" => CODE_STARTS,
            given => given,
        };
        let sysml = metaclass_of(new.get("sysml"));
        let uml = metaclass_of(new.get("uml"));
        // What is something in UML or SysML starts with its kind's outline, most with none.
        let takes = kind_details(kind);
        let given = new["shape"].as_str().unwrap_or("");
        let shape = match sysml.as_str() {
            "" => given,
            _ => outline_of(&takes, &sysml),
        };
        let shape = outline_in_uml(&takes, &uml).unwrap_or(shape);
        Ok(Self {
            uml: Some(uml),
            sysml: Some(sysml),
            features: SysmlForm::of(new.get("sysml")),
            members: UmlForm::of(new.get("uml")),
            icons: new.get("icons").cloned(),
            ..Self::plain(kind, technology, shape)
        })
    }

    fn plain(kind: &str, technology: &str, shape: &str) -> Self {
        Self {
            of: None,
            kind: kind.to_string(),
            takes: kind_details(kind),
            name: String::new(),
            description: String::new(),
            technology: technology.to_string(),
            code: code_of(technology),
            instances: String::new(),
            external: false,
            shape: shape.to_string(),
            columns: Vec::new(),
            rows: false,
            uml: None,
            sysml: None,
            sysml_was: None,
            features: SysmlForm::default(),
            uml_was: None,
            members: UmlForm::default(),
            stereotypes: Vec::new(),
            linked: None,
            icons: None,
            constrains: false,
            is_port: false,
        }
    }

    /// What was typed and picked over what it started with, `changed` the field picked in just now. What
    /// is another workspace's stays that (J99).
    fn typed(&mut self, form: &Map<String, Value>, changed: Option<&str>) {
        let text = |id| text_in(form, id);
        if self.linked.is_none() {
            self.name = text("name").unwrap_or_else(|| self.name.clone());
            self.description = text("description").unwrap_or_else(|| self.description.clone());
            let external = form.get("external").and_then(Value::as_bool);
            self.external = external.unwrap_or(self.external);
        }
        for (id, said) in [
            ("technology", &mut self.technology),
            ("language", &mut self.code.0),
            ("construct", &mut self.code.1),
            ("instances", &mut self.instances),
            ("shape", &mut self.shape),
        ] {
            if let Some(now) = text(id) {
                *said = now;
            }
        }
        self.members.typed(form);
        self.uml = text("uml.metaclass").or(self.uml.take());
        // It is drawn as UML draws its kind: a class with no outline of its own, a node as a box in 3D (`umlMade`).
        if changed == Some("uml.metaclass")
            && let Some(outline) = outline_in_uml(&self.takes, self.metaclass())
        {
            self.shape = outline.to_string();
        }
        self.features.typed(form);
        self.sysml = text("sysml.metaclass").or(self.sysml.take());
        // A definition and a usage are told apart by their corners, a package is a folder (`sysmlMade`).
        if changed == Some("sysml.metaclass") && !self.in_sysml().is_empty() {
            self.shape = outline_of(&self.takes, self.in_sysml()).to_string();
        }
        if let Some(columns) = form.get("columns").and_then(Value::as_array) {
            self.columns.clone_from(columns);
            self.rows = true;
        }
        // Another language has other things: its most usual one, unless it has the same word (`codePicked`).
        let has = constructs(&self.code.0);
        if changed == Some("language")
            && !has.contains(&self.code.1.as_str())
            && let Some(first) = has.first()
        {
            self.code.1 = (*first).to_string();
        }
    }

    fn metaclass(&self) -> &str {
        self.uml.as_deref().unwrap_or_default()
    }

    fn in_sysml(&self) -> &str {
        self.sysml.as_deref().unwrap_or_default()
    }

    /// What follows from what it says: code's technology, and a row of a table to type into (`rowsToType`).
    fn settled(mut self, ws: &Workspace, view: &View) -> Self {
        if let Some(kind) = self.sysml.as_deref().filter(|kind| !kind.is_empty()) {
            self.features.made(kind);
        }
        if let Some(kind) = self.uml.as_deref().filter(|kind| !kind.is_empty()) {
            // Of a new box: those applied where the view is.
            let at = (self.of.as_deref()).or(view.scope.as_deref()).unwrap_or("");
            self.stereotypes = uml::stereotypes_at(ws, at);
            self.members.made(kind, &self.stereotypes);
        }
        if self.takes.language {
            self.technology = code_technology(&self.code.0, &self.code.1);
        }
        if self.is_table() {
            self.rows = true;
            if self.columns.is_empty() {
                self.columns = vec![json!({ "name": "", "type": "", "key": "" })];
            }
        }
        self
    }

    fn asked(ws: &Workspace, view: &View, asked: &Value) -> Result<Self, Fault> {
        let mut form = Self::started(ws, view, asked)?;
        form.constrains = form.of.is_none() && asked["constraintOn"].is_object();
        form.is_port = form.of.is_none() && asked["portOn"].is_string();
        let changed = asked["changed"].as_str();
        let typed = asked["form"].as_object();
        if let Some(typed) = typed {
            form.typed(typed, changed);
        }
        // An object has the slots of its class as its form opens and once either is picked: one that was
        // taken away since stays away.
        if typed.is_none() || matches!(changed, Some("uml.metaclass" | "uml.classifier")) {
            let kind = form.metaclass().to_string();
            form.members.fill_slots(ws, &kind, form.uml_was.as_ref());
        }
        Ok(form.settled(ws, view))
    }

    fn is_table(&self) -> bool {
        self.takes.shape && self.shape == "table"
    }

    /// A sticky note is its text alone (J69). A class or a part drawn as one is a class or a part.
    fn is_note(&self) -> bool {
        self.shape == "stickyNote" && self.metaclass().is_empty() && self.in_sysml().is_empty()
    }

    /// An OCL constraint goes by its text too (J113).
    fn is_constraint(&self) -> bool {
        self.metaclass() == "Constraint"
    }

    /// What each field says, by its id.
    fn held(&self) -> Map<String, Value> {
        let mut held = Map::new();
        let mut put = |id: &str, said: Value| held.insert(id.to_string(), said);
        put("name", json!(self.name));
        put("description", json!(self.description));
        if self.takes.language {
            put("language", json!(self.code.0));
            put("construct", json!(self.code.1));
        }
        if self.takes.technology {
            put("technology", json!(self.technology));
        }
        if self.takes.instances {
            put("instances", json!(self.instances));
        }
        if self.takes.external {
            put("external", json!(self.external));
        }
        if self.takes.shape {
            put("shape", json!(self.shape));
        }
        if self.rows {
            put("columns", json!(self.columns));
        }
        if let Some(uml) = &self.uml {
            put("uml.metaclass", json!(uml));
        }
        for (id, said) in self.members.held() {
            put(&id, said);
        }
        if let Some(sysml) = &self.sysml {
            put("sysml.metaclass", json!(sysml));
        }
        for (id, said) in self.features.held() {
            put(&id, said);
        }
        held
    }

    /// The fields in C4's order (J127), how it looks last.
    fn fields(&self, ws: &Workspace) -> Vec<Value> {
        let mut all = Vec::new();
        let note = self.is_note();
        if !note || self.constrains || self.is_port {
            all.push(field("name", "text", "Title", json!({})));
        }
        let sysml = self.in_sysml();
        if self.sysml.is_some() && !note {
            let was = metaclass_of(self.sysml_was.as_ref());
            all.push(field(
                "sysml.metaclass",
                "choice",
                "SysML kind",
                json!({ "title": "What it is in SysML v2", "choices": sysml_kinds(&was), "asks": "form" }),
            ));
            all.extend(flags(sysml));
        }
        if self.is_constraint() || self.constrains {
            all.push(self.members.ocl());
        }
        let in_uml = !self.metaclass().is_empty();
        if in_uml {
            let (kind, offered) = (self.metaclass(), &self.stereotypes);
            all.extend(uml::fields(ws, &self.members, kind, offered));
        }
        if !sysml.is_empty() {
            all.extend(sysml_fields(sysml));
        }
        // A constraint is its OCL.
        if !self.is_constraint() && (self.linked.is_none() || !self.description.is_empty()) {
            let (label, hint) = if note {
                (
                    "Note",
                    "What to remember. Markdown works; Ctrl or Cmd with Enter adds it.",
                )
            } else if self.takes.language {
                (
                    "Description",
                    "Fields, then --- on a line of its own, then methods. Markdown works.",
                )
            } else {
                ("Description", "What it does. Markdown works.")
            };
            all.push(field(
                "description",
                "markdown",
                label,
                json!({ "hint": hint }),
            ));
        }
        if self.is_table() {
            all.push(field("columns", "columns", "Columns", json!({})));
        }
        if self.takes.language {
            let more = json!({ "choices": languages(), "asks": "form" });
            all.push(field("language", "choice", "Language", more));
            let has = construct_choices(&self.code.0);
            let (shown, more) = if has.is_empty() {
                ("text", json!({ "hint": "e.g. Zig struct" }))
            } else {
                ("choice", json!({ "choices": has }))
            };
            all.push(field("construct", shown, "What it is", more));
        }
        if self.takes.technology {
            let more = json!({ "hint": "e.g. Vue 3 or PostgreSQL" });
            all.push(field("technology", "text", "Technology", more));
        }
        if self.takes.instances {
            let more = json!({ "hint": "x1..10", "title": "How many instances it runs, e.g. 1..10", "max": 20 });
            all.push(field("instances", "text", "Instances", more));
        }
        if self.takes.external {
            all.push(field("external", "check", "External: not ours", json!({})));
        }
        if self.takes.shape && !note && !in_uml && sysml.is_empty() {
            let more = json!({ "choices": shapes(), "under": STYLE, "asks": "form" });
            all.push(field("shape", "choice", "Shape", more));
        }
        if self.uml.is_some() && !note {
            let more = json!({ "title": "What it is in UML", "choices": uml_kinds(), "under": STYLE, "asks": "form" });
            all.push(field("uml.metaclass", "choice", "UML", more));
        }
        all.extend(uml::beside_its_kind(self.metaclass()));
        all
    }

    /// `boxFormMenu`, with what each field says.
    fn told(&self, ws: &Workspace) -> Value {
        let what = if self.is_note() {
            "sticky note".to_string()
        } else if !self.in_sysml().is_empty() {
            sysml_name(self.in_sysml()).to_lowercase()
        } else {
            kind_label(&self.kind).unwrap_or_default().to_lowercase()
        };
        let does = if self.of.is_some() { "Edit" } else { "New" };
        let mut told = json!({
            "title": format!("{does} {what}"),
            "form": self.held(),
            "fields": self.fields(ws),
        });
        if let Some(from) = &self.linked {
            told["linked"] = json!({
                "says": format!("From {from}: change its name and description there. \"Update from sources\" on the Overview brings them here."),
                "fixed": ["name", "description", "external"],
            });
        }
        if let Some(from) = self
            .of
            .as_deref()
            .and_then(|id| from_its_definition(ws, id))
        {
            told["inherited"] = from;
        }
        // Open where a look was picked.
        let open = !self.shape.is_empty() || !self.metaclass().is_empty();
        told["open"] = if open { json!([STYLE]) } else { json!([]) };
        told
    }

    /// `boxSaid`: what is changed of the box, or said of a new one.
    fn said(&self) -> Map<String, Value> {
        let mut said = Map::new();
        let mut put = |key: &str, value: Value| said.insert(key.to_string(), value);
        put("description", json!(self.description));
        put("technology", json!(self.technology));
        put("instances", json!(self.instances));
        put("external", json!(self.external));
        put("shape", json!(self.shape));
        put("columns", json!(self.columns));
        if !self.metaclass().is_empty() {
            let uml = (self.members).said(self.metaclass(), self.uml_was.as_ref());
            put("uml", uml);
        } else if self.of.is_some() {
            put("uml", Value::Null);
        }
        if !self.in_sysml().is_empty() {
            let sysml = (self.features).said(self.in_sysml(), self.sysml_was.as_ref());
            put("sysml", sysml);
        } else if self.sysml_was.is_some() {
            put("sysml", Value::Null);
        }
        if let Some(icons) = self.icons.as_ref().filter(|_| self.of.is_none()) {
            put("icons", icons.clone());
        }
        said
    }
}

/// The outline of what was picked in SysML, where the box can have one.
fn outline_of(takes: &KindDetails, kind: &str) -> &'static str {
    if takes.shape { outline(kind) } else { "" }
}

/// The same in UML; none where it leaves the box the one it has.
fn outline_in_uml(takes: &KindDetails, kind: &str) -> Option<&'static str> {
    let outline = uml::outline(kind)?;
    Some(if takes.shape { outline } else { "" })
}

/// Of a box a part has from its definition (J152, J172): why nothing of it is changed here, and what opens
/// the definition that says it. None for a box of its own.
fn from_its_definition(ws: &Workspace, id: &str) -> Option<Value> {
    let copy = object(ws, id).filter(|copy| is_inherited(copy.sysml.as_ref()))?;
    let boxes = ws.model.objects.iter().map(|one| (one.id.as_str(), &**one));
    let (usage, definition) = inherited_from(&boxes.collect(), copy);
    let usage = &usage.unwrap_or(copy).name;
    let named = definition.map_or("", |definition| definition.name.as_str());
    let (from, opens) = if named.is_empty() {
        (String::new(), "its definition")
    } else {
        (format!(" \"{named}\""), named)
    };
    let mut told = json!({
        "says": format!("\"{usage}\" has this from its definition{from}: change it there."),
        "opens": format!("Open {opens}"),
    });
    if let Some(definition) = definition {
        told["definition"] = json!(definition.id);
    }
    Some(told)
}

/// `{box}` or `{new: {kind, shape?, …}}`, later with the `form` as it stands and the field that was
/// `changed` → what the form asks: `{title, form, fields, linked?, inherited?, open}`.
pub(in super::super) fn form(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    Ok(BoxForm::asked(ws, view, asked)?.told(ws))
}

/// What is to be said first, by its field.
fn missing(field: &str, says: &str) -> Value {
    json!({ "missing": { field: says } })
}

/// `addPortEvent`: the port the form is of, on the border of the box `id`, whatever kind it says it is.
fn port_on(opened: &Opened, form: &BoxForm, id: &str) -> Result<Value, Fault> {
    port_owner(&opened.workspace, opened.view(), id)?;
    let change = event(vec![
        ("type", Some(json!("portAdded"))),
        ("view", Some(json!(opened.view_id))),
        ("object", Some(json!(id))),
        ("name", Some(json!(form.name))),
        ("uml", form.said().remove("uml")),
    ]);
    // What a part has from its definition is added there: refused as the change would be.
    match inherited_change_problem(&opened.workspace, &change) {
        Some(problem) => refused(problem),
        None => Ok(json!({ "event": change })),
    }
}

/// `addConstraintEvent`: the constraint the form is of, on a box or a line.
fn constraint_on(opened: &Opened, form: &BoxForm, on: &Value) -> Result<Value, Fault> {
    let specification = trim(form.members.text("specification"));
    if specification.is_empty() {
        return Ok(missing("uml.specification", "Give it its OCL."));
    }
    let (ws, view) = (&opened.workspace, opened.view());
    let (key, id) = match (on["object"].as_str(), on["connection"].as_str()) {
        (Some(id), None) => ("object", id),
        (None, Some(line)) => ("connection", line),
        _ => return refused("A constraint is on a box or on a line."),
    };
    if key == "object" {
        constrains_box(ws, view, id)?;
    } else {
        constrains_line(ws, view, id)?;
    }
    // Without a title it goes by its OCL (J113).
    let name = Some(trim(&form.name)).filter(|name| !name.is_empty());
    let change = event(vec![
        ("type", Some(json!("constraintAdded"))),
        ("view", Some(json!(opened.view_id))),
        (key, Some(json!(id))),
        ("specification", Some(json!(specification))),
        ("name", name.map(Value::from)),
    ]);
    Ok(json!({ "event": change }))
}

/// `{box, form}` or `{new, form, at? | middle? | portOn? | constraintOn?}` → `{event}`, or `{missing}`.
pub(in super::super) fn saved(
    session: &mut Session,
    asked: &Value,
    measure: &Measure,
) -> Result<Value, Fault> {
    let opened = session.opened()?;
    let form = BoxForm::asked(&opened.workspace, opened.view(), asked)?;
    let said = form.said();
    let event = if let Some(id) = &form.of {
        // What a part has from its definition is changed there: refused as the change would be.
        let change = json!({ "type": "objectEdited", "object": id });
        if let Some(problem) = inherited_change_problem(&opened.workspace, &change) {
            return Err(Fault::Refused(problem));
        }
        edit_box_event(&opened, measure, id, form.name, said)?
    } else {
        // A note goes by its text, and so does a constraint; a port never.
        let by_text = !form.is_port && (form.is_note() || form.is_constraint());
        if !by_text && trim(&form.name).is_empty() {
            return Ok(missing("name", UNNAMED));
        }
        if let Some(id) = asked["portOn"].as_str() {
            return port_on(&opened, &form, id);
        }
        if form.constrains {
            return constraint_on(&opened, &form, &asked["constraintOn"]);
        }
        add_box_event(
            &opened,
            measure,
            &form.kind,
            form.name,
            said,
            Wanted::of(asked),
        )?
    };
    Ok(json!({ "event": event }))
}
