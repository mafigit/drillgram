//! A view written as SysML v2 text (`packages/model/src/sysml/text/export.ts`, J142): the model under its boxes,
//! each box a definition, a usage or a package, nested as the text nests them, with its compartments' rows, its doc
//! and its kept text as members; the lines as the statements SysML has for them, each in the box it is written in;
//! what the diagram draws beyond SysML in the package at the end (`sysml_layout.rs`).

mod behaviour;
mod cases;
mod editor;
mod interconnection;
mod into_text;
mod names;
mod requirements;
mod views;
mod words;

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::model::{Connection, View, Workspace};
use crate::session::Fault;
use crate::sysml_data::{is_behaviour_line, is_interconnection_line};
use crate::sysml_layout::{self, Diagram, Tree, diagram_of_view};
use interconnection::Carried;
use names::Names;
use words::{Described, Lines, is, list, member, text, texts};

/// A line between two boxes of the text.
struct Line<'d> {
    from: usize,
    to: usize,
    said: &'d Connection,
}

impl<'d> Line<'d> {
    fn sysml(&self) -> Option<&'d Value> {
        self.said.sysml.as_ref()
    }

    fn metaclass(&self) -> Option<&'d str> {
        self.text("metaclass")
    }

    fn text(&self, key: &str) -> Option<&'d str> {
        text(self.sysml(), key)
    }

    fn label(&self) -> Option<&'d str> {
        self.said.label.as_deref()
    }
}

/// What a line is written as.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Statement {
    Interconnection,
    Behaviour,
    Requirement,
    Allocation,
}

type Owner = Option<usize>;

struct Writer<'d> {
    names: Names<'d>,
    lines: Vec<Line<'d>>,
    /// The lines from each box, in order.
    from: Vec<Vec<usize>>,
    /// The lines whose statements stand in a box (none: the top of the text), in order.
    placed: HashMap<(Statement, Owner), Vec<usize>>,
    messages: Vec<(Owner, Vec<&'d serde_json::Map<String, Value>>)>,
    diagram: &'d Diagram<'d>,
}

impl<'d> Writer<'d> {
    fn of(diagram: &'d Diagram<'d>, tree: &'d Tree) -> Writer<'d> {
        let mut names = Names::of(diagram, tree);
        names.name_behaviour();
        let node = |id: &str| tree.nodes.get(id).copied();
        let lines = diagram.lines.iter().filter_map(|(from, to, said)| {
            let (from, to) = (node(from)?, node(to)?);
            Some(Line { from, to, said })
        });
        let mut writer = Writer {
            names,
            lines: lines.collect(),
            from: vec![Vec::new(); diagram.elements.len()],
            placed: HashMap::new(),
            messages: sysml_layout::messages_by_owner(diagram, tree),
            diagram,
        };
        for (at, line) in writer.lines.iter().enumerate() {
            writer.from[line.from].push(at);
            if let Some(place) = writer.place_of(line) {
                writer.placed.entry(place).or_default().push(at);
            }
        }
        writer
    }

    /// The statement a line is, and the box it stands in; none for one written elsewhere: in a header, right after
    /// the box it comes from, in a case's objective or as a dependency at the end of the text.
    fn place_of(&self, line: &Line) -> Option<(Statement, Owner)> {
        let metaclass = line.metaclass();
        if is_interconnection_line(metaclass) {
            return Some((Statement::Interconnection, self.around(line)));
        }
        if is_behaviour_line(metaclass) {
            let is_apart = if behaviour::is_else(line) {
                !self.is_state_else(line)
            } else {
                self.is_entry(line.from)
            };
            return (!is_apart).then(|| (Statement::Behaviour, self.names.parent(line.from)));
        }
        match metaclass? {
            "Verify" if self.is_verification(line.from) => None,
            "Verify" | "Require" | "Assume" => Some((Statement::Requirement, Some(line.from))),
            "Satisfy" | "Derivation" | "Refinement" => {
                Some((Statement::Requirement, self.around(line)))
            }
            "AllocationUsage" | "AllocationDefinition" => {
                Some((Statement::Allocation, self.around(line)))
            }
            _ => None,
        }
    }

    /// The innermost box around both ends of a line, neither of them; none for the top of the text.
    fn around(&self, line: &Line) -> Owner {
        let theirs: Vec<usize> = self.names.outward(self.names.parent(line.to)).collect();
        let mut around = self.names.outward(self.names.parent(line.from));
        around.find(|at| theirs.contains(at))
    }

    /// The lines whose statements of a kind stand in an owner.
    fn lines_in(&self, statement: Statement, owner: Owner) -> impl Iterator<Item = &Line<'d>> {
        let placed = self.placed.get(&(statement, owner));
        placed.into_iter().flatten().map(|at| &self.lines[*at])
    }

    fn lines_from(&self, at: usize) -> impl Iterator<Item = &Line<'d>> {
        self.from[at].iter().map(|at| &self.lines[*at])
    }

    /// How a statement in an owner names a box.
    fn name_in(&self, owner: Owner, target: usize) -> String {
        self.names.reference(owner, None, target)
    }

    /// The boxes the lines of a header from a box name.
    fn header(&self, at: usize, metaclasses: &[&str]) -> Vec<String> {
        if self.names.metaclass(at) == Some("Package") {
            return Vec::new();
        }
        let lines = self.lines_from(at);
        lines
            .filter(|line| line.metaclass().is_some_and(|m| metaclasses.contains(&m)))
            .map(|line| {
                self.names
                    .reference(self.names.parent(at), Some(at), line.to)
            })
            .collect()
    }

    /// `typeOf`: a box's type as the text writes it, `~FuelPort` conjugated; a line of feature typing says it where
    /// the box says none.
    fn type_of(&self, at: usize) -> Option<String> {
        let sysml = self.names.sysml(at);
        let own = text(sysml, "type").map(|typed| {
            let conjugated = if is(sysml, "isConjugated") { "~" } else { "" };
            format!("{conjugated}{typed}")
        });
        own.or_else(|| self.header(at, &["FeatureTyping"]).into_iter().next())
    }

    /// `describe`: a box as its lines. `inside` has those of its members; none for the box alone, without its boxes
    /// and what stands in it as a statement.
    fn describe(&self, at: usize, inside: Option<&mut [Lines]>) -> Lines {
        if let Some(junction) = self.junction(at) {
            return member(&junction);
        }
        let sysml = self.names.sysml(at);
        let owner = Some(at);
        let rows = |key, metaclass| {
            let rows = list(sysml, key).iter();
            rows.map(move |row| Described::row(metaclass, row).written())
        };
        let mut members: Vec<Lines> = Vec::new();
        members.extend(requirements::rows(sysml, requirements::FIRST));
        members.extend(self.objective(at).map(|objective| member(&objective)));
        members.extend(rows("attributes", "AttributeUsage"));
        members.extend(rows("ports", "PortUsage"));
        members.extend(requirements::rows(sysml, requirements::ROWS));
        let is_alone = inside.is_none();
        self.behaviour(at, inside, &mut members);
        if !is_alone {
            members.extend(self.statements(owner));
        }
        members.extend(texts(sysml, "unmapped").map(member));
        members.extend(text(sysml, "expression").map(member));
        let is_package = self.names.metaclass(at) == Some("Package");
        let typed = self.type_of(at).filter(|_| !is_package);
        let conjugated = typed.as_ref().and_then(|typed| typed.strip_prefix('~'));
        let described = Described {
            metaclass: self.names.metaclass(at).unwrap_or("PartUsage"),
            name: self.names.name(at),
            short_name: text(sysml, "shortName"),
            is_abstract: is(sysml, "isAbstract"),
            direction: text(sysml, "direction"),
            is_conjugated: conjugated.is_some(),
            typed: conjugated.map(str::to_string).or(typed),
            multiplicity: text(sysml, "multiplicity"),
            specializes: self.header(at, &["Specialization", "Subsetting"]),
            redefines: self.header(at, &["Redefinition"]),
            doc: text(sysml, "doc"),
            members,
        };
        self.behaviour_element(at, described)
    }

    /// The statements that stand in a box, or at the top of the text, after its boxes: connections and flows,
    /// requirements, allocations, views, includes and messages.
    fn statements(&self, owner: Owner) -> Vec<Lines> {
        let mut said = Vec::new();
        let connections = self.lines_in(Statement::Interconnection, owner);
        said.extend(connections.map(|line| self.interconnection(line, owner, Carried::Checked)));
        if owner.is_none() {
            let lines = self.lines_in(Statement::Behaviour, None);
            said.extend(lines.map(|line| self.succession(line)));
            let is_plain = |line: &&Line| matches!(line.metaclass(), None | Some("Dependency"));
            let dependencies = self.lines.iter().filter(is_plain);
            said.extend(dependencies.map(|line| self.dependency(line)));
        }
        let requirements = self.lines_in(Statement::Requirement, owner);
        said.extend(self.requirements(owner, requirements));
        let allocations = self.lines_in(Statement::Allocation, owner);
        said.extend(allocations.map(|line| self.allocation(line, owner)));
        said.extend(self.views_in(owner));
        said.extend(self.includes_and_messages(owner));
        said.iter().map(|text| member(text)).collect()
    }

    /// `dependencyText`: a dependency, or a plain line, at the end of the text.
    fn dependency(&self, line: &Line) -> String {
        let label = line.label().map_or(String::new(), |label| {
            format!("{} ", crate::sysml::sysml_name(label))
        });
        let [from, to] = [line.from, line.to].map(|end| self.name_in(None, end));
        format!("dependency {label}from {from} to {to};")
    }

    /// `fresh`: a diagram drawn in the app as text.
    fn fresh(&self) -> String {
        let tree = self.names.tree;
        // The members of a box before the box: by a list, as boxes nest to any depth.
        let mut inside = vec![Lines::new(); self.diagram.elements.len()];
        for at in tree.order.iter().rev() {
            let said = self.describe(*at, Some(&mut inside));
            inside[*at] = said;
        }
        let mut members = Vec::new();
        for &root in &tree.roots {
            self.member_of_text(root, None, &mut inside, &mut members);
        }
        members.extend(self.statements(None));
        let names = self.names.in_package();
        let package = sysml_layout::package(self.diagram, tree, &|at| names[at].clone());
        members.push(member(&package));
        let members: Vec<String> = members.iter().map(|lines| lines.join("\n")).collect();
        members.join("\n\n") + "\n"
    }
}

/// What `validateDiagram` can find wrong with a view's diagram: its boxes and lines. Its views and
/// sequences are the workspace's, whose own check read the same of them.
fn checked_part(diagram: &Diagram) -> Value {
    let elements = diagram.elements.iter().map(|element| {
        let mut said = serde_json::to_value(element.object).expect("it is JSON");
        let fields = said.as_object_mut().expect("a box is an object");
        for key in ["parent", "sources", "uml", "columns", "svg", "drawnText"] {
            fields.shift_remove(key);
        }
        if let Some(around) = element.inside {
            fields.insert("inside".into(), json!(around));
        }
        said
    });
    let relationships = diagram.lines.iter().map(|(from, to, line)| {
        let mut said = json!({ "from": from, "to": to });
        for (key, value) in [("colour", &line.colour), ("line", &line.line)] {
            if let Some(value) = value {
                said[key] = json!(value);
            }
        }
        said
    });
    json!({
        "level": "context",
        "title": "",
        "elements": elements.collect::<Vec<_>>(),
        "relationships": relationships.collect::<Vec<_>>(),
    })
}

/// `sysmlFormat.serialize(sysmlDiagramOfView(ws, view))`.
pub(crate) fn write(ws: &Workspace, view: &View) -> Result<String, Fault> {
    let diagram = diagram_of_view(ws, view);
    crate::export::checked(&checked_part(&diagram))?;
    let tree = sysml_layout::tree(&diagram);
    let writer = Writer::of(&diagram, &tree);
    let sources = ws.sysml_sources.as_deref().unwrap_or_default();
    let of_view = |source: &&Value| text(Some(source), "view") == Some(&view.id);
    let Some(source) = sources.iter().find(of_view) else {
        return Ok(writer.fresh());
    };
    let id = |source: &Value| text(Some(source), "id").map(str::to_string);
    let others = sources.iter().filter(|one| id(one) != id(source));
    let context: Vec<&str> = others.filter_map(|one| text(Some(one), "text")).collect();
    into_text::edited(writer, source, &context)
}
