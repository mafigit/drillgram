//! `llmText.ts` of the model: the workspace as Markdown for a language model or an agent (J135), what is there
//! and how it hangs together, by name and id, without where the cards stand.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::describe::adr_name;
use crate::display::notation::{print_attribute, print_operation};
use crate::event::truthy;
use crate::js::{collapse_spaces, is_space, trim, value_string};
use crate::model::{Connection, Decision, ModelObject, View, Workspace};
use crate::sysml_layout::{in_key_order, view_title};

const ABOUT: &str = "Drillgram workspace as Markdown, for a language model or an agent. Every box is listed once, inside what it is a part of; the ids are those the workspace and its tools use.";

/// `oneLine`: a name or a label on one line.
fn one_line(text: &str) -> String {
    trim(&collapse_spaces(text)).to_string()
}

fn some(text: Option<&str>) -> Option<&str> {
    text.filter(|t| !t.is_empty())
}

/// What stands in a list of texts, as `join` writes it.
fn joined(list: Option<&Value>) -> Option<String> {
    let list = list?.as_array().filter(|list| !list.is_empty())?;
    let texts: Vec<String> = list.iter().map(value_string).collect();
    Some(texts.join(", "))
}

/// `kindOf`: what a box is, as its card says it: "external software system", "container: Vue".
fn kind_of(o: &ModelObject) -> String {
    let said = match (&o.uml, o.kind.as_str()) {
        (Some(uml), _) => {
            let stereotypes = joined(uml.get("stereotypes"))
                .map(|names| format!(" «{names}»"))
                .unwrap_or_default();
            let metaclass = uml.get("metaclass").map(value_string).unwrap_or_default();
            format!("UML {metaclass}{stereotypes}")
        }
        (None, "code") => o.technology.clone().unwrap_or_else(|| "code".to_string()),
        (None, "box") => match some(o.shape.as_deref()) {
            Some("stickyNote") => "note".to_string(),
            Some(shape) => format!("box, {shape}"),
            None => "box".to_string(),
        },
        (None, "softwareSystem") => "software system".to_string(),
        (None, "infrastructureNode") => "infrastructure node".to_string(),
        (None, "deploymentNode") => "deployment node".to_string(),
        (None, kind) => kind.to_string(),
    };
    let external = if o.external == Some(true) {
        format!("external {said}")
    } else {
        said
    };
    match some(o.technology.as_deref()) {
        Some(technology) if o.kind != "code" => format!("{external}: {}", one_line(technology)),
        _ => external,
    }
}

/// `block`: text that may run over lines, each line indented under its list item.
fn block(text: &str, indent: &str) -> String {
    let lines: Vec<String> = trim(text)
        .split('\n')
        .map(|line| match line.chars().all(is_space) {
            true => String::new(),
            false => format!("{indent}{line}"),
        })
        .collect();
    lines.join("\n")
}

/// The members of a classifier, those of a class as a whole marked so (`printAttribute`, `printOperation`).
fn members(uml: &Value, key: &str, print: fn(&Value) -> String) -> Option<String> {
    let list = uml.get(key)?.as_array().filter(|list| !list.is_empty())?;
    let marked = |member: &Value| {
        let mark = |key: &str, mark: &'static str| {
            if truthy(member.get(key)) { mark } else { "" }
        };
        let of_operation = if key == "operations" {
            mark("isAbstract", "{abstract} ")
        } else {
            ""
        };
        format!(
            "{}{of_operation}{}",
            mark("isStatic", "{static} "),
            print(member)
        )
    };
    Some(list.iter().map(marked).collect::<Vec<_>>().join("; "))
}

/// What every section looks up.
struct Written<'w> {
    ws: &'w Workspace,
    objects: HashMap<&'w str, &'w ModelObject>,
    connections: HashMap<&'w str, &'w Connection>,
    /// How many boxes have a name.
    named: HashMap<String, usize>,
    /// A tag with its group: "Ownership: Team A".
    tags: HashMap<&'w str, String>,
}

impl<'w> Written<'w> {
    fn of(ws: &'w Workspace) -> Self {
        let mut named = HashMap::new();
        for o in &ws.model.objects {
            *named.entry(one_line(&o.name)).or_default() += 1;
        }
        let groups = ws.tags.iter().flatten();
        let tags = groups.flat_map(|group| {
            let of = one_line(&group.name);
            (group.tags.iter())
                .map(move |t| (t.id.as_str(), format!("{of}: {}", one_line(&t.name))))
        });
        Written {
            ws,
            objects: (ws.model.objects.iter())
                .map(|o| (o.id.as_str(), &**o))
                .collect(),
            connections: (ws.model.connections.iter())
                .map(|c| (c.id.as_str(), &**c))
                .collect(),
            named,
            tags: tags.collect(),
        }
    }

    /// `ref`: a box by its name, and its id too where another box has that name.
    fn name(&self, id: &str) -> String {
        let Some(o) = self.objects.get(id) else {
            return format!("`{id}`");
        };
        let said = one_line(&o.name);
        if self.named.get(&said).is_some_and(|n| *n > 1) {
            format!("{said} (`{id}`)")
        } else {
            said
        }
    }

    fn names<'a>(&self, ids: impl IntoIterator<Item = &'a str>) -> String {
        let names: Vec<String> = ids.into_iter().map(|id| self.name(id)).collect();
        names.join(", ")
    }

    fn line(&self, from: &str, to: &str) -> String {
        format!("{} → {}", self.name(from), self.name(to))
    }

    /// A box with what is said of it, each a line.
    fn boxed(&self, o: &ModelObject, depth: usize, lines: &mut Vec<String>) {
        let indent = "  ".repeat(depth);
        let head = format!(
            "{indent}- **{}** ({}, id `{}`)",
            one_line(&o.name),
            kind_of(o),
            o.id
        );
        match some(o.description.as_deref().map(trim)) {
            None => lines.push(head),
            Some(said) if said.contains('\n') => {
                lines.push(head);
                lines.push(block(said, &format!("{indent}  ")));
            }
            Some(said) => lines.push(format!("{head}: {said}")),
        }
        let mut detail = |what: &str, said: Option<String>| {
            if let Some(said) = said {
                lines.push(format!("{indent}  - {what}: {said}"));
            }
        };
        let tags: Vec<&str> = (o.tags.iter().flatten())
            .filter_map(|id| self.tags.get(id.as_str()).map(String::as_str))
            .collect();
        detail("Tags", (!tags.is_empty()).then(|| tags.join(", ")));
        let icons = o.icons.as_ref().filter(|icons| !icons.is_empty());
        detail("Icon", icons.map(|icons| icons.join(", ")));
        detail(
            "Instances",
            some(o.instances.as_deref()).map(str::to_string),
        );
        let columns = o.columns.as_ref().filter(|columns| !columns.is_empty());
        detail(
            "Columns",
            columns.map(|columns| {
                let column = |c: &crate::model::TableColumn| {
                    let key = c.key.as_deref().map(str::to_uppercase);
                    let said = [Some(one_line(&c.name)), c.column_type.clone(), key];
                    let said: Vec<String> =
                        (said.into_iter().flatten().filter(|s| !s.is_empty())).collect();
                    said.join(" ")
                };
                columns.iter().map(column).collect::<Vec<_>>().join(", ")
            }),
        );
        let uml = o.uml.as_ref();
        detail(
            "Attributes",
            uml.and_then(|uml| members(uml, "attributes", print_attribute)),
        );
        detail(
            "Operations",
            uml.and_then(|uml| members(uml, "operations", print_operation)),
        );
        detail("Literals", uml.and_then(|uml| joined(uml.get("literals"))));
        let mut from: Vec<String> = Vec::new();
        for source in o.sources.iter().flatten() {
            let name = one_line(&source.workspace_name);
            if !from.contains(&name) {
                from.push(name);
            }
        }
        let gathered = o.sources.as_ref().is_some_and(|all| !all.is_empty());
        detail("Gathered from", gathered.then(|| from.join(", ")));
    }

    /// The boxes, each under the one it is a part of; those whose parents go round in a ring stand at the top.
    fn boxes(&self) -> Vec<String> {
        let mut children: HashMap<Option<&str>, Vec<&'w ModelObject>> = HashMap::new();
        for o in &self.ws.model.objects {
            let parent = (o.parent.as_deref()).filter(|id| self.objects.contains_key(id));
            children.entry(parent).or_default().push(o);
        }
        let mut seen: HashSet<&str> = HashSet::new();
        let mut lines = Vec::new();
        let tops = children.get(&None).into_iter().flatten().copied();
        for top in tops.chain(self.ws.model.objects.iter().map(|o| &**o)) {
            let mut left = vec![(top, 0)];
            while let Some((o, depth)) = left.pop() {
                if !seen.insert(&o.id) {
                    continue;
                }
                self.boxed(o, depth, &mut lines);
                let inside = children.get(&Some(o.id.as_str())).into_iter().flatten();
                left.extend(inside.rev().map(|child| (*child, depth + 1)));
            }
        }
        lines
    }

    fn relationship(&self, c: &Connection) -> String {
        let said = [
            (c.uml.as_ref()).map(|uml| {
                let metaclass = uml.get("metaclass").map(value_string).unwrap_or_default();
                format!("UML {metaclass}")
            }),
            some(c.label.as_deref()).map(one_line),
            some(c.technology.as_deref()).map(|t| format!("[{}]", one_line(t))),
        ];
        let said: Vec<String> = (said.into_iter().flatten().filter(|s| !s.is_empty())).collect();
        let line = self.line(&c.from, &c.to);
        if said.is_empty() {
            format!("- {line}")
        } else {
            format!("- {line}: {}", said.join(" "))
        }
    }

    /// A view with the boxes on it, and a flow's steps.
    fn diagram(&self, view: &View) -> String {
        let notation = some(view.notation.as_deref())
            .map(|notation| format!(", {notation}"))
            .unwrap_or_default();
        let placed = view.positions.keys().map(|id| (id.as_str(), ())).collect();
        let shown: Vec<&str> = in_key_order(placed)
            .into_iter()
            .map(|(id, ())| id)
            .filter(|id| self.objects.contains_key(id))
            .collect();
        let mut said = format!(
            "- **{}** (id `{}`{notation})",
            one_line(&view_title(self.ws, view)),
            view.id
        );
        if !shown.is_empty() {
            said.push_str(&format!(": {}", self.names(shown)));
        }
        if let Some(interaction) = &view.interaction {
            said.push_str(&format!(
                "\n  - Sequence diagram of the interaction `{interaction}`"
            ));
        }
        for (i, step) in (view.flow.iter().flat_map(|flow| &flow.steps)).enumerate() {
            let Some(c) = self.connections.get(step.connection.as_str()) else {
                continue;
            };
            let line = if step.reverse == Some(true) {
                self.line(&c.to, &c.from)
            } else {
                self.line(&c.from, &c.to)
            };
            let technology = some(step.technology.as_deref())
                .map(|t| format!(" [{}]", one_line(t)))
                .unwrap_or_default();
            said.push_str(&format!(
                "\n  {}. {line}: {}{technology}",
                i + 1,
                one_line(&step.text)
            ));
        }
        said
    }

    /// The groups of tags, each tag with the boxes that have it.
    fn tag_groups(&self) -> Vec<String> {
        let mut tagged: HashMap<&str, Vec<&str>> = HashMap::new();
        for o in &self.ws.model.objects {
            for tag in o.tags.iter().flatten() {
                let on = tagged.entry(tag).or_default();
                // A tag a box has twice is on it once.
                if on.last() != Some(&o.id.as_str()) {
                    on.push(&o.id);
                }
            }
        }
        let mut lines = Vec::new();
        for group in (self.ws.tags.iter().flatten()).filter(|group| !group.tags.is_empty()) {
            lines.push(format!("- **{}**", one_line(&group.name)));
            for tag in &group.tags {
                let on = tagged.get(tag.id.as_str());
                let on = on.map(|ids| format!(": {}", self.names(ids.iter().copied())));
                lines.push(format!(
                    "  - {}{}",
                    one_line(&tag.name),
                    on.unwrap_or_default()
                ));
            }
        }
        lines
    }

    fn decision(&self, d: &Decision) -> String {
        let status = match d.superseded_by {
            Some(by) => format!("{} by {}", d.status, adr_name(by)),
            None => d.status.clone(),
        };
        let boxes = d.boxes.iter().flatten().map(|id| self.name(id));
        let lines = (d.connections.iter().flatten())
            .filter_map(|id| self.connections.get(id.as_str()))
            .map(|c| self.line(&c.from, &c.to));
        let about: Vec<String> = boxes.chain(lines).collect();
        let about = if about.is_empty() {
            String::new()
        } else {
            format!(" About: {}.", about.join(", "))
        };
        let mut parts = vec![
            format!("### {}: {}", adr_name(d.number), one_line(&d.title)),
            format!("Status: {status}, {}.{about}", d.date),
        ];
        for (heading, text) in [
            ("Context", &d.context),
            ("Decision", &d.decision),
            ("Consequences", &d.consequences),
        ] {
            if let Some(text) = some(text.as_deref().map(trim)) {
                parts.push(format!("#### {heading}"));
                parts.push(text.to_string());
            }
        }
        parts.join("\n\n")
    }
}

/// `workspaceAsMarkdown`: the workspace, called `name`.
pub(crate) fn workspace_as_markdown(name: &str, ws: &Workspace) -> String {
    let written = Written::of(ws);
    let mut sections = vec![format!("# {}", one_line(name)), ABOUT.to_string()];
    let mut section = |heading: &str, list: Vec<String>, between: &str| {
        if !list.is_empty() {
            sections.push(format!("## {heading}"));
            sections.push(list.join(between));
        }
    };
    section("Boxes", written.boxes(), "\n");
    let lines = ws.model.connections.iter();
    let lines = lines.map(|c| written.relationship(c)).collect();
    section("Relationships", lines, "\n");
    let views = ws.views.iter().map(|view| written.diagram(view)).collect();
    section("Diagrams", views, "\n");
    section("Tags", written.tag_groups(), "\n");
    let decisions = ws.decisions.iter().flatten();
    let decisions = decisions.map(|d| written.decision(d)).collect();
    section("Decisions", decisions, "\n\n");
    sections.join("\n\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What no workspace of the editor has, and the reference writes all the same: boxes that are parts of
    /// each other, and ids a JavaScript object lists first.
    #[test]
    fn boxes_in_a_ring_stand_at_the_top_and_number_ids_come_first() {
        let boxed = |id: &str, parent: Option<&str>| {
            let mut one = serde_json::json!({ "id": id, "kind": "container", "name": id });
            if let Some(parent) = parent {
                one["parent"] = parent.into();
            }
            one
        };
        let at = serde_json::json!({ "x": 0, "y": 0 });
        let ws: Workspace = serde_json::from_value(serde_json::json!({
            "model": {
                "objects": [boxed("a", Some("b")), boxed("b", Some("a")), boxed("c", Some("gone")), boxed("10", None), boxed("9", None)],
                "connections": [],
            },
            "views": [{ "id": "landscape", "positions": { "a": at, "10": at, "9": at }, "connections": [] }],
        }))
        .expect("a workspace");
        assert_eq!(
            workspace_as_markdown(" Two\n words ", &ws),
            format!(
                "# Two words\n\n{ABOUT}\n\n## Boxes\n\n\
                 - **c** (container, id `c`)\n- **10** (container, id `10`)\n- **9** (container, id `9`)\n\
                 - **a** (container, id `a`)\n  - **b** (container, id `b`)\n\n\
                 ## Diagrams\n\n- **Overview** (id `landscape`): 9, 10, a\n"
            )
        );
    }
}
