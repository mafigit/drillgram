//! XMI 2.5.1 of a UML 2.5.1 model (`diagram/xmi.ts` of the model): the open view as a `uml:Model` named after its
//! title, each box a packaged element or kept by the element it stands in, each line one too or kept by one of its
//! ends. What each is in UML a mapping writes, a file for each as in the model; the first that takes it.

mod activity;
mod class;
mod clauses;
mod constraint;
mod context;
mod deployment;
mod interaction;
mod interchange;
mod node;
mod object;
mod packages;
mod parts;
mod profile;
mod state;
mod structure;
mod unmapped;
mod use_case;

use indexmap::IndexMap;
use serde_json::{Map, Value};

use super::drawn::Drawn;
use super::words::{id, is, list, metaclass, text};
use crate::session::Fault;
use context::{Context, UML, name};
use node::{Id, element, node};
use parts::flag;

/// The mappings, in the order they are asked and write (`XMI_MAPPERS`).
#[derive(Clone, Copy, PartialEq)]
enum Mapper {
    Package,
    PackageImport,
    Constraint,
    UseCase,
    State,
    Activity,
    Structure,
    Deployment,
    Object,
    Interaction,
    Class,
    Unmapped,
}

const MAPPERS: [Mapper; 12] = [
    Mapper::Package,
    Mapper::PackageImport,
    Mapper::Constraint,
    Mapper::UseCase,
    Mapper::State,
    Mapper::Activity,
    Mapper::Structure,
    Mapper::Deployment,
    Mapper::Object,
    Mapper::Interaction,
    Mapper::Class,
    Mapper::Unmapped,
];

impl Mapper {
    fn takes_box(self, one: &Value, context: &Context) -> bool {
        match self {
            Mapper::Package => packages::takes_box(one, context),
            Mapper::Constraint => constraint::takes_box(one, context),
            Mapper::UseCase => use_case::takes_box(one),
            Mapper::State => state::takes_box(one),
            Mapper::Activity => activity::takes_box(one),
            Mapper::Structure => structure::takes_box(one, context),
            Mapper::Deployment => deployment::takes_box(one),
            Mapper::Object => object::takes_box(one),
            Mapper::Class => class::takes_box(one),
            Mapper::Unmapped => true,
            Mapper::PackageImport | Mapper::Interaction => false,
        }
    }

    fn takes_line(self, line: &Value, context: &Context) -> bool {
        match self {
            Mapper::Package => packages::takes_applied(line, context),
            Mapper::PackageImport => packages::takes_import(line, context),
            Mapper::UseCase => use_case::takes_line(line, context),
            Mapper::State => state::takes_line(line, context),
            Mapper::Activity => activity::takes_line(line, context),
            Mapper::Structure => structure::takes_line(line, context),
            Mapper::Deployment => deployment::takes_line(line, context),
            Mapper::Object => object::takes_line(line, context),
            Mapper::Class => class::takes_line(line, context),
            Mapper::Unmapped => true,
            Mapper::Constraint | Mapper::Interaction => false,
        }
    }

    /// The metaclass a box this mapping takes is written as.
    fn metaclass(self, one: &Value) -> &str {
        match self {
            Mapper::Activity => activity::written_as(metaclass(one).unwrap_or_default()),
            Mapper::Unmapped => "Class",
            _ => metaclass(one).unwrap_or("Class"),
        }
    }

    fn write(self, context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
        match self {
            Mapper::Package => packages::write(context, boxes, lines),
            Mapper::PackageImport => packages::write_imports(context, lines),
            Mapper::Constraint => constraint::write(context, boxes),
            Mapper::UseCase => use_case::write(context, boxes, lines),
            Mapper::State => state::write(context, boxes, lines),
            Mapper::Activity => activity::write(context, boxes, lines),
            Mapper::Structure => structure::write(context, boxes, lines),
            Mapper::Deployment => deployment::write(context, boxes, lines),
            Mapper::Object => object::write(context, boxes, lines),
            Mapper::Interaction => interaction::write(context),
            Mapper::Class => class::write(context, boxes, lines),
            Mapper::Unmapped => unmapped::write(context, boxes, lines),
        }
    }
}

/// `withoutSysml`: the diagram without SysML, which is not UML; a port usage that is no UML port is stuck on nothing.
fn without_sysml(mut diagram: Value) -> Value {
    let parts = |diagram: &mut Value, key: &str, change: fn(&mut Map<String, Value>)| {
        let all = diagram.get_mut(key).and_then(Value::as_array_mut);
        for one in all.into_iter().flatten().filter_map(Value::as_object_mut) {
            change(one);
        }
    };
    parts(&mut diagram, "elements", |one| {
        let Some(sysml) = one.shift_remove("sysml") else {
            return;
        };
        let is_port = one.get("uml").and_then(|uml| text(uml, "metaclass")) == Some("Port");
        let is_note = one.get("shape").and_then(Value::as_str) == Some("stickyNote");
        if text(&sysml, "metaclass") == Some("PortUsage") && !is_port && !is_note {
            one.shift_remove("attachedTo");
        }
    });
    parts(&mut diagram, "relationships", |one| {
        one.shift_remove("sysml");
    });
    diagram
}

/// The elements of the file by their ids, as they stand when they are written.
fn ids_in(context: &Context, all: &[Id], found: &mut IndexMap<String, Id>) {
    for from in all {
        context.nodes.walk(*from, |at, node| {
            if let Some(id) = node.id() {
                found.insert(id.to_string(), at);
            }
        });
    }
}

fn missing(words: String) -> Fault {
    Fault::Refused(words)
}

/// The boxes: their description, and what Drillgram keeps of them (`keep`).
fn keep_boxes(context: &Context, by_id: &IndexMap<String, Id>) -> Result<(), Fault> {
    let roles: Vec<(&str, &Value)> = (["boundary", "enclosing"].into_iter())
        .filter_map(|role| Some((role, context.diagram.get(role)?)))
        .collect();
    for one in context.boxes {
        let of = id(one);
        let at = *by_id
            .get(of)
            .ok_or_else(|| missing(format!("XMI has no element for the box {of}")))?;
        let none = one.get("uml").is_none().then_some("none");
        // The first of the frames is the boundary, whichever the diagram has.
        let role = roles.iter().rposition(|(_, frame)| id(frame) == of);
        let mut kept = node("");
        kept = match role {
            Some(role) => kept
                .keeping("role", if role == 0 { "boundary" } else { "enclosing" })
                .keeping("members", members(roles[role].1))
                .keeping("uml", none),
            None => {
                let external = text(one, "kind") == Some("box") && is(one, "external");
                let mut kept = kept.keeping("uml", none);
                for part in ["shape", "fill", "inside", "region", "attachedTo"] {
                    kept = kept.keeping(part, text(one, part));
                }
                kept.keeping("external", flag(external))
            }
        };
        let columns = list(one, "columns").iter().map(|column| {
            let mut made = node("column");
            for part in ["name", "type", "key"] {
                made = made.with(part, text(column, part));
            }
            context.add(made)
        });
        let mut parts: Vec<Id> = columns.collect();
        let comment = text(one, "description").map(|said| {
            let body = context.nodes.body(said);
            let comment = element("ownedComment", "Comment", &format!("{of}.comment"));
            context.add(comment.with("annotatedElement", of).holding([body]))
        });
        context.nodes.change(at, |node| {
            for (key, value) in std::mem::take(&mut node.kept).0 {
                kept.kept.set(&key, value);
            }
            node.kept = kept.kept;
            parts.append(&mut node.parts);
            node.parts = parts;
            // The name as given, where its element says another.
            let said = node.kept.get("name").or(node.attributes.get("name"));
            if said != Some(name(one)) {
                node.kept.set("name", Some(name(one).to_string()));
            }
            if let Some(comment) = comment {
                node.children.insert(0, comment);
            }
        });
    }
    Ok(())
}

fn members(of: &Value) -> String {
    let members = list(of, "members").iter().filter_map(Value::as_str);
    members.collect::<Vec<&str>>().join(" ")
}

/// The package of the types of the file's own, which it needs beside the diagram's boxes.
fn types_of(context: &Context) -> Option<(Id, Vec<Id>)> {
    let (made, parts) = (context.made_types.borrow(), context.part_types.borrow());
    if made.is_empty() && parts.is_empty() {
        return None;
    }
    let classes = context.made_classes.borrow();
    let mut types = Vec::new();
    for (name, id) in made.iter() {
        let of = if classes.contains(name) {
            "Class"
        } else {
            "PrimitiveType"
        };
        types.push(context.add(element("packagedElement", of, id).with("name", name)));
    }
    for (part, id) in parts.iter() {
        let made = element("packagedElement", "Class", id)
            .with("name", context.box_of(part).map(name))
            .keeping("role", "partType");
        types.push(context.add(made));
    }
    let package = element("packagedElement", "Package", "drillgram-types")
        .with("name", "Types")
        .keeping("role", "types")
        .holding(types.iter().copied());
    Some((context.add(package), types))
}

/// What UML keeps in another element goes into it, after its comments and what was put in it before; the rest is
/// the model's.
fn put_in_owners(
    context: &Context,
    written: Vec<Id>,
    by_id: &IndexMap<String, Id>,
) -> Result<Vec<Id>, Fault> {
    let mut packaged = Vec::new();
    // How many elements each has that stand before the next put in it.
    let mut before: IndexMap<Id, usize> = IndexMap::new();
    for at in written {
        let (owner, id, named) = (context.nodes).read(at, |node| {
            (
                node.owner.clone(),
                node.id().map(str::to_string),
                node.owner_attribute,
            )
        });
        let Some(owner) = owner else {
            packaged.push(at);
            continue;
        };
        let id = id.unwrap_or_default();
        let into = *by_id
            .get(&owner)
            .ok_or_else(|| missing(format!("XMI has no element {owner} to keep {id} in")))?;
        let place = before.entry(into).or_insert_with(|| {
            let held = context.nodes.read(into, |node| node.children.clone());
            let is_comment = |at: &Id| (context.nodes).read(*at, |node| node.tag == "ownedComment");
            let comments = held.iter().filter(|at| is_comment(at)).count();
            let owned = |at: &&Id| (context.nodes).read(**at, |node| node.owner.is_some());
            comments + held.iter().skip(comments).filter(owned).count()
        });
        context.nodes.change(into, |node| {
            node.children.insert(*place, at);
            if let Some(named) = named {
                let said = node
                    .attributes
                    .get(named)
                    .map(|before| format!("{before} {id}"));
                node.attributes.set(named, Some(said.unwrap_or(id)));
            }
        });
        *place += 1;
    }
    Ok(packaged)
}

/// The stereotypes of C4 on the boxes and lines, and those a box has, as instances at the root of the file.
fn applications_of(context: &Context, plan: &mut profile::Plan) -> (Vec<Id>, bool) {
    let mut applications = Vec::new();
    let mut uses_c4 = false;
    for one in context.boxes {
        if let Some(kind) = text(one, "kind").and_then(profile::c4_stereotype) {
            uses_c4 = true;
            applications.push(
                context.add(
                    node(&format!("C4:{kind}"))
                        .with("xmi:id", format!("{}.C4", id(one)))
                        .with("base_Element", id(one))
                        .with("technology", text(one, "technology"))
                        .with("external", flag(is(one, "external")))
                        .with("instances", text(one, "instances")),
                ),
            );
        }
        let written = context.metaclass_of(id(one)).unwrap_or("Class");
        applications.extend(plan.applications_of(context, one, written));
    }
    for (line, id) in context.lines.iter().zip(&context.line_ids) {
        let technology = text(line, "technology");
        if line.get("uml").is_some() && technology.is_none() {
            continue;
        }
        uses_c4 = true;
        applications.push(
            context.add(
                node("C4:Relationship")
                    .with("xmi:id", format!("{id}.C4"))
                    .with("base_Element", id)
                    .with("technology", technology),
            ),
        );
    }
    (applications, uses_c4)
}

/// `xmiFormat.serialize` of a diagram that is valid, with where the view draws it.
pub(super) fn write(diagram: Value, drawn: &Drawn) -> Result<String, Fault> {
    let diagram = without_sysml(diagram);
    let mut boxes = list(&diagram, "elements").to_vec();
    for frame in ["boundary", "enclosing"]
        .iter()
        .filter_map(|key| diagram.get(key))
    {
        let mut one = Map::new();
        for key in ["id", "kind", "name", "uml"] {
            if let Some(said) = frame.get(key) {
                one.insert(key.into(), said.clone());
            }
        }
        boxes.push(Value::Object(one));
    }
    let context = &Context::of(&diagram, &boxes);
    let mut plan = profile::plan(context);

    // Who writes what. Ports last: a port of a part belongs to the type of a box written as a part.
    let is_port = |at: &usize| metaclass(&boxes[*at]) == Some("Port");
    let (ports, others): (Vec<usize>, Vec<usize>) = (0..boxes.len()).partition(is_port);
    for at in others.into_iter().chain(ports) {
        let one = &boxes[at];
        if context.claimed.borrow().contains(id(one)) {
            continue;
        }
        let mapper = MAPPERS
            .into_iter()
            .find(|mapper| mapper.takes_box(one, context));
        context.mapper_of.borrow_mut()[at] = mapper;
    }
    let mapper_of_line = |(at, line): (usize, &Value)| {
        let mut mappers = MAPPERS.into_iter().filter(|_| !plan.lines.contains(&at));
        mappers.find(|mapper| mapper.takes_line(line, context))
    };
    let line_mappers: Vec<Option<Mapper>> = context
        .lines
        .iter()
        .enumerate()
        .map(mapper_of_line)
        .collect();
    let theirs = |all: &[Option<Mapper>], mapper: Mapper| -> Vec<usize> {
        (0..all.len())
            .filter(|at| all[*at] == Some(mapper))
            .collect()
    };
    let mut written = Vec::new();
    for mapper in MAPPERS {
        let boxes = theirs(&context.mapper_of.borrow(), mapper);
        written.extend(mapper.write(context, &boxes, &theirs(&line_mappers, mapper)));
    }
    packages::nest(context, &written);

    let (applications, uses_c4) = applications_of(context, &mut plan);
    let profiles = plan.written(context);
    let mut by_id = IndexMap::new();
    ids_in(context, &written, &mut by_id);
    let profile_ids: Vec<Id> = profiles.iter().map(|one| one.0).collect();
    ids_in(context, &profile_ids, &mut by_id);

    keep_boxes(context, &by_id)?;
    let types = types_of(context);
    for at in types.iter().flat_map(|types| &types.1) {
        let id = context
            .nodes
            .read(*at, |node| node.id().map(str::to_string));
        by_id.insert(id.unwrap_or_default(), *at);
    }
    let mut packaged = put_in_owners(context, written, &by_id)?;
    for (line, of) in context.lines.iter().zip(&context.line_ids) {
        let (from, to) = context::ends(line);
        let at = *by_id.get(of).ok_or_else(|| {
            missing(format!(
                "XMI has no element for the relationship {from} -> {to}"
            ))
        })?;
        context.nodes.change(at, |node| {
            let before = std::mem::take(&mut node.kept).0;
            let none = line.get("uml").is_none().then(|| "none".to_string());
            node.kept.set("uml", none);
            for part in ["colour", "line"] {
                node.kept.set(part, text(line, part).map(str::to_string));
            }
            for (key, value) in before {
                node.kept.set(&key, value);
            }
        });
    }
    packaged.extend(types.map(|types| types.0));

    // Each profile is applied to the model.
    let applied = |id: &str, profile: &str| {
        context.add(
            element("profileApplication", "ProfileApplication", id).with("appliedProfile", profile),
        )
    };
    let mut held = Vec::new();
    held.extend(uses_c4.then(|| applied("drillgram-model-C4", "drillgram-C4")));
    for (_, id, _, _) in &profiles {
        held.push(match *id {
            "drillgram-stereotypes" => applied("drillgram-model-stereotypes", id),
            id => applied(&format!("drillgram-model-profile-{id}"), id),
        });
    }
    held.extend(packaged);
    let elements: Vec<&str> = boxes[..context.elements].iter().map(id).collect();
    let frames = list(&diagram, "frames").iter().map(|frame| {
        let mut made = node("frame");
        for part in ["id", "name", "style", "parent"] {
            made = made.with(part, text(frame, part));
        }
        context.add(made.with("members", members(frame)))
    });
    let model = context.add(
        node("uml:Model")
            .with("xmi:id", "drillgram-model")
            .with("name", context.title())
            .keeping("version", "1")
            .keeping("level", text(&diagram, "level"))
            .keeping("notation", text(&diagram, "notation"))
            .keeping(
                "elements",
                (!elements.is_empty()).then(|| elements.join(" ")),
            )
            .keeping(
                "relationships",
                (!context.lines.is_empty()).then(|| context.line_ids.join(" ")),
            )
            .parts(frames)
            .holding(held),
    );
    let laid_out = interchange::write(context, drawn, &by_id);
    let mut root = node("xmi:XMI")
        .with("xmlns:xmi", "http://www.omg.org/spec/XMI/20131001")
        .with("xmlns:uml", UML)
        .with("xmlns:C4", uses_c4.then_some(profile::C4_URI));
    for (_, _, prefix, uri) in &profiles {
        root = root.with(&format!("xmlns:{prefix}"), *uri);
    }
    let di = laid_out.map(|_| format!("{UML}/UMLDI"));
    let dc = laid_out.map(|_| "http://www.omg.org/spec/DD/20131001/DC");
    let root = context.add(
        root.with("xmlns:umldi", di)
            .with("xmlns:dc", dc)
            .holding([model])
            .holding(uses_c4.then(|| profile::c4_profile(context)))
            .holding(profile_ids)
            .holding(applications)
            .holding(laid_out),
    );
    Ok(format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n{}",
        context.nodes.write(root)
    ))
}
