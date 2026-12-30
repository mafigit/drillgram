//! The form of a box (J127, J46, J56, J69, J84, J99): what it asks and what it saves, as apps/web's
//! `session/boxFormMenu.ts` and `canvas/boxForm.ts` have it. A class (J89) has the fields of `classes.rs`; a
//! box that is another kind of UML or one of SysML, or is made it, has fields that are not known here yet:
//! it is `unported`, by the name of its kind.

use serde_json::{Map, Value, json};

use super::super::box_menus::box_asked;
use super::super::edit::{add_box_event, edit_box_event, point_of};
use super::super::{Fault, Session};
use super::choices::{
    code_of, code_technology, construct_choices, constructs, languages, shapes, sysml_kinds,
    sysml_name, uml_kinds, uml_name,
};
use super::classes::{ClassForm, abstract_field, fields as class_fields, is_known, is_profiled};
use super::{STYLE, field, text_in};
use crate::deleting::{KindDetails, kind_details};
use crate::js::trim;
use crate::model::{ModelObject, View, Workspace};
use crate::scene::cards::linked_from;
use crate::scene::frames::kind_label;
use crate::sysml::nearest_notation;
use crate::text::Measure;

/// `CODE_STARTS`: what code starts as unless a language was picked.
const CODE_STARTS: &str = "Go struct";
const NOTHING: &str = "A form is of a box or of a kind.";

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
    sysml_was: String,
    /// What it says in UML, as the box has it and as its fields hold it.
    uml_was: Option<Value>,
    class: ClassForm,
    /// The workspaces it is gathered from (J99), by name.
    linked: Option<String>,
    icons: Option<Value>,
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
        let sysml = metaclass_of(object.sysml.as_ref());
        Self {
            of: Some(object.id.clone()),
            name: object.name.clone(),
            description: object.description.clone().unwrap_or_default(),
            instances: object.instances.clone().unwrap_or_default(),
            external: object.external == Some(true),
            columns: columns.collect(),
            uml: Some(metaclass_of(object.uml.as_ref())),
            sysml_was: sysml.clone(),
            sysml: Some(sysml),
            uml_was: object.uml.clone(),
            class: ClassForm::of(object.uml.as_ref()),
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
        // A class starts without an outline of its own.
        let shape = if uml.is_empty() {
            new["shape"].as_str().unwrap_or("")
        } else {
            ""
        };
        Ok(Self {
            uml: Some(uml),
            sysml_was: sysml.clone(),
            sysml: Some(sysml),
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
            sysml_was: String::new(),
            uml_was: None,
            class: ClassForm::default(),
            linked: None,
            icons: None,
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
        self.class.typed(form);
        self.uml = text("uml.metaclass").or(self.uml.take());
        // Made a class it is drawn as UML draws one, with no outline of its own (`umlMade`).
        if changed == Some("uml.metaclass") && !self.metaclass().is_empty() {
            self.shape = String::new();
        }
        self.sysml = text("sysml.metaclass").or(self.sysml.take());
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

    /// What follows from what it says: code's technology, and a row of a table to type into (`rowsToType`).
    fn settled(mut self, ws: &Workspace) -> Result<Self, Fault> {
        // Their fields are not known here yet.
        let unported = |what: &str| Err(Fault::Unported(what.to_string()));
        if let Some(kind) = self.sysml.as_deref().filter(|kind| !kind.is_empty()) {
            return unported(sysml_name(kind));
        }
        if let Some(kind) = self.uml.as_deref().filter(|kind| !kind.is_empty()) {
            if !is_known(kind) {
                return unported(uml_name(kind));
            }
            if is_profiled(ws) {
                return unported("Stereotypes of a profile");
            }
            self.class.made(kind);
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
        Ok(self)
    }

    fn asked(ws: &Workspace, view: &View, asked: &Value) -> Result<Self, Fault> {
        let mut form = Self::started(ws, view, asked)?;
        if let Some(given) = asked["form"].as_object() {
            form.typed(given, asked["changed"].as_str());
        }
        form.settled(ws)
    }

    fn is_table(&self) -> bool {
        self.takes.shape && self.shape == "table"
    }

    /// A sticky note is its text alone (J69). A class drawn as one is a class.
    fn is_note(&self) -> bool {
        self.shape == "stickyNote" && self.metaclass().is_empty()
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
        for (id, said) in self.class.held() {
            put(id, said);
        }
        if let Some(sysml) = &self.sysml {
            put("sysml.metaclass", json!(sysml));
        }
        held
    }

    /// The fields in C4's order (J127), how it looks last.
    fn fields(&self) -> Vec<Value> {
        let mut all = Vec::new();
        let note = self.is_note();
        if !note {
            all.push(field("name", "text", "Title", json!({})));
        }
        if self.sysml.is_some() && !note {
            all.push(field(
                "sysml.metaclass",
                "choice",
                "SysML kind",
                json!({ "title": "What it is in SysML v2", "choices": sysml_kinds(&self.sysml_was), "asks": "form" }),
            ));
        }
        let class = !self.metaclass().is_empty();
        if class {
            all.extend(class_fields(self.metaclass()));
        }
        if self.linked.is_none() || !self.description.is_empty() {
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
        if self.takes.shape && !note && !class {
            let more = json!({ "choices": shapes(), "under": STYLE, "asks": "form" });
            all.push(field("shape", "choice", "Shape", more));
        }
        if self.uml.is_some() && !note {
            let more = json!({ "title": "What it is in UML", "choices": uml_kinds(), "under": STYLE, "asks": "form" });
            all.push(field("uml.metaclass", "choice", "UML", more));
        }
        if class {
            all.push(abstract_field());
        }
        all
    }

    /// `boxFormMenu`, with what each field says.
    fn told(&self) -> Value {
        let what = if self.is_note() {
            "sticky note".to_string()
        } else {
            kind_label(&self.kind).unwrap_or_default().to_lowercase()
        };
        let does = if self.of.is_some() { "Edit" } else { "New" };
        let mut told = json!({
            "title": format!("{does} {what}"),
            "form": self.held(),
            "fields": self.fields(),
        });
        if let Some(from) = &self.linked {
            told["linked"] = json!({
                "says": format!("From {from}: change its name and description there. \"Update from sources\" on the Overview brings them here."),
                "fixed": ["name", "description", "external"],
            });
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
            let uml = (self.class).said(self.metaclass(), self.uml_was.as_ref());
            put("uml", uml);
        } else if self.of.is_some() {
            put("uml", Value::Null);
        }
        if let Some(icons) = self.icons.as_ref().filter(|_| self.of.is_none()) {
            put("icons", icons.clone());
        }
        said
    }
}

/// `{box}` or `{new: {kind, shape?, …}}`, later with the `form` as it stands and the field that was
/// `changed` → what the form asks: `{title, form, fields, linked?, open}`.
pub(in super::super) fn form(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    Ok(BoxForm::asked(ws, view, asked)?.told())
}

/// `{box, form}` or `{new, form, at?}` → `{event}`, or `{missing}`: what is to be said first, by its field.
pub(in super::super) fn saved(
    session: &mut Session,
    asked: &Value,
    measure: &Measure,
) -> Result<Value, Fault> {
    let opened = session.opened()?;
    let form = BoxForm::asked(&opened.workspace, opened.view(), asked)?;
    let said = form.said();
    let event = if let Some(id) = &form.of {
        edit_box_event(&opened, measure, id, form.name, said)?
    } else {
        // A note goes by its text.
        if !form.is_note() && trim(&form.name).is_empty() {
            return Ok(json!({ "missing": { "name": "Give it a name." } }));
        }
        let at = asked.get("at").filter(|at| at.is_object()).map(point_of);
        add_box_event(&opened, measure, &form.kind, form.name, said, at)?
    };
    Ok(json!({ "event": event }))
}
