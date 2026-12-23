//! A profile's change that is more than one change of a box (UML 15/15, `uml/profileEvents.ts`):
//! a stereotype defined in a profile, `stereotypeDefined`. The profile is made on the Overview,
//! applied, when there is none of that name; the stereotype in it with its tags; a metaclass box
//! for each metaclass it extends, and the extension to it, on the profile's diagram.

use std::borrow::Cow;

use serde_json::{Value, json};

use crate::boxes::{self, PointArg};
use crate::event::Applied;
use crate::js;
use crate::model::{ModelObject, ROOT_VIEW_ID, Workspace};
use crate::shared::Shared;
use crate::uml::metaclass;
use crate::uml_data::tidy_attribute;

/// `named`: a text with its runs of white space one space, trimmed; `''` for what is no text.
fn named(value: &Value) -> String {
    let Some(said) = value.as_str() else {
        return String::new();
    };
    let mut out = String::new();
    let mut space = false;
    for c in said.chars() {
        if js::is_space(c) {
            space = true;
        } else {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            out.push(c);
        }
    }
    out
}

/// `uniqueTags`: each once by name, the last said of a name.
fn unique_tags(tags: &[Value]) -> Vec<Value> {
    tags.iter()
        .enumerate()
        .filter(|(at, tag)| {
            !tags[at + 1..]
                .iter()
                .any(|later| later.get("name") == tag.get("name"))
        })
        .map(|(_, tag)| tag.clone())
        .collect()
}

struct Profiling {
    w: Workspace,
    changed: bool,
}

impl Profiling {
    /// A box added on a view, given back: the one the model did not have before.
    fn add(
        &mut self,
        view: &str,
        name: &str,
        details: Value,
    ) -> Applied<Option<Shared<ModelObject>>> {
        let added = boxes::add_object(
            &self.w,
            view,
            Some(&json!("box")),
            Some(&json!(name)),
            Some(&details),
            PointArg::None,
            None,
        )?;
        let Cow::Owned(added) = added else {
            return Ok(None);
        };
        let made = added
            .model
            .objects
            .iter()
            .find(|o| !self.w.model.objects.iter().any(|b| b.id == o.id))
            .cloned();
        if made.is_some() {
            self.w = added;
            self.changed = true;
        }
        Ok(made)
    }

    fn own(&self, profile: &str, metaclass_said: &str, name: &str) -> Option<Shared<ModelObject>> {
        self.w
            .model
            .objects
            .iter()
            .find(|o| {
                o.parent.as_deref() == Some(profile)
                    && metaclass(o.uml.as_ref()) == Some(metaclass_said)
                    && o.name == name
            })
            .cloned()
    }
}

/// `applyProfileEvent` for `stereotypeDefined`.
pub fn define_stereotype<'a>(ws: &'a Workspace, event: &Value) -> Applied<Cow<'a, Workspace>> {
    let none = Value::Null;
    let field = |key: &str| event.get(key).unwrap_or(&none);
    let (profile_name, stereotype_name) = (named(field("profile")), named(field("stereotype")));
    let mut metaclasses: Vec<String> = Vec::new();
    for said in field("extends").as_array().into_iter().flatten() {
        let said = named(said);
        if !said.is_empty() && !metaclasses.contains(&said) {
            metaclasses.push(said);
        }
    }
    if profile_name.is_empty() || stereotype_name.is_empty() || metaclasses.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let tags: Vec<Value> = field("tags")
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(tidy_attribute)
        .collect();
    let mut p = Profiling {
        w: ws.clone(),
        changed: false,
    };
    let found =
        p.w.model
            .objects
            .iter()
            .find(|o| metaclass(o.uml.as_ref()) == Some("Profile") && o.name == profile_name)
            .cloned();
    let profile = match found {
        Some(profile) => profile,
        None => {
            if let Cow::Owned(opened) = boxes::open_view(&p.w, ROOT_VIEW_ID)? {
                p.w = opened;
            }
            let details =
                json!({ "shape": "folder", "uml": { "metaclass": "Profile", "applied": true } });
            match p.add(ROOT_VIEW_ID, &profile_name, details)? {
                Some(made) => made,
                None => return Ok(Cow::Borrowed(ws)),
            }
        }
    };
    let inside = format!("inside-{}", profile.id);
    if let Cow::Owned(opened) = boxes::open_view(&p.w, &inside)? {
        p.w = opened;
        p.changed = true;
    }
    let stereotype = match p.own(&profile.id, "Stereotype", &stereotype_name) {
        None => {
            let details =
                json!({ "uml": { "metaclass": "Stereotype", "attributes": unique_tags(&tags) } });
            match p.add(&inside, &stereotype_name, details)? {
                Some(made) => made,
                None => return Ok(Cow::Borrowed(ws)),
            }
        }
        Some(stereotype) => {
            if !tags.is_empty() {
                let had: Vec<Value> = stereotype
                    .uml
                    .as_ref()
                    .and_then(|u| u.get("attributes"))
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default();
                let mut merged: Vec<Value> = had
                    .iter()
                    .map(|tag| {
                        tags.iter()
                            .rev()
                            .find(|one| one.get("name") == tag.get("name"))
                            .unwrap_or(tag)
                            .clone()
                    })
                    .collect();
                merged.extend(
                    tags.iter()
                        .filter(|tag| !had.iter().any(|one| one.get("name") == tag.get("name")))
                        .cloned(),
                );
                let mut uml = stereotype
                    .uml
                    .as_ref()
                    .and_then(Value::as_object)
                    .cloned()
                    .unwrap_or_default();
                uml.insert("attributes".into(), Value::Array(unique_tags(&merged)));
                let details = json!({ "uml": Value::Object(uml) });
                let edited = boxes::edit_object(
                    &p.w,
                    &stereotype.id,
                    Some(&json!(stereotype.name)),
                    Some(&details),
                )?;
                if let Cow::Owned(edited) = edited {
                    p.w = edited;
                    p.changed = true;
                }
            }
            stereotype
        }
    };
    for name in &metaclasses {
        let found = p.own(&profile.id, "Metaclass", name);
        let found = match found {
            Some(found) => Some(found),
            None => p.add(
                &inside,
                name,
                json!({ "uml": { "metaclass": "Metaclass" } }),
            )?,
        };
        let Some(target) = found else {
            continue;
        };
        let extended = p.w.model.connections.iter().any(|c| {
            c.from == stereotype.id
                && c.to == target.id
                && metaclass(c.uml.as_ref()) == Some("Extension")
        });
        if extended {
            continue;
        }
        let uml = json!({ "metaclass": "Extension" });
        if let Cow::Owned(drawn) = boxes::connect(
            &p.w,
            &inside,
            &stereotype.id,
            &target.id,
            None,
            Some(&uml),
            None,
        )? {
            p.w = drawn;
            p.changed = true;
        }
    }
    Ok(if p.changed {
        Cow::Owned(p.w)
    } else {
        Cow::Borrowed(ws)
    })
}
