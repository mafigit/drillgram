//! The interconnection view written as SysML v2 text (`exportInterconnection.ts`, SysML 4/10): a connection, an
//! interface, a binding or a flow as a statement in the innermost box around its ends, each end a feature chain
//! from there down to its box; a connection of more than two ends as the statement of its junction. A flow a
//! connection carries stays as it was written while its names still say it, else it is written from its parts.

use serde_json::Value;

use super::names::unquoted;
use super::words::{Lines, again, is, list, many, spaced, text};
use super::{Line, Owner, Writer};
use crate::scene::frames::sysml_keyword;
use crate::sysml::sysml_name;
use crate::sysml_data::{between, is_junction, is_usage};
use crate::sysml_text::cst::Child;
use crate::sysml_text::document::parse;
use crate::sysml_text::parser::Language;
use crate::sysml_text::reading::{junction_flows, same_end, steps_of};

const DEFINITIONS: [&str; 3] = [
    "ConnectionDefinition",
    "InterfaceDefinition",
    "FlowDefinition",
];

/// `replace(/^'(.*)'$/, '$1')`: a step without its quotes, its escapes kept.
fn bare(step: &str) -> &str {
    between(step, '\'', '\'').unwrap_or(step)
}

/// A step as the name it says: `'b c'` is `b c`.
fn name_of(step: &str) -> String {
    match between(step, '\'', '\'') {
        Some(_) => unquoted(step),
        None => step.to_string(),
    }
}

/// `writtenSteps`: the steps of a chain, each a plain name; none for one qualified, from the top or conjugated.
fn written_steps(chain: &str) -> Option<Vec<&str>> {
    let steps = steps_of(chain);
    let is_plain = !steps.is_empty() && steps.join(".") == crate::js::trim(chain);
    (is_plain && !chain.contains([':', '$', '~'])).then_some(steps)
}

/// `CarriedFlows`: how a statement writes the flows its line carries.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Carried {
    /// Each kept text with its names following the line, else from its parts.
    Checked,
    Parts,
    /// None, but the body there is: the header alone, for a statement whose body stays.
    Header,
}

/// An end of a junction as its statement writes it: `[1] s ::> a.x`.
#[derive(PartialEq)]
pub(super) struct WrittenEnd {
    pub chain: String,
    pub name: Option<String>,
    pub multiplicity: Option<String>,
}

/// A flow or a message a line carries, from its parts between the ends of these names.
pub(super) fn flow_statement(flow: &Value, names: [&str; 2]) -> String {
    let said = Some(flow);
    let kind = text(said, "kind").unwrap_or_default();
    let [mut from, mut to] = names.map(|name| match kind {
        "flow" => format!("{name}.self"),
        _ => name.to_string(),
    });
    if is(said, "isReversed") {
        (from, to) = (to, from);
    }
    let declared = spaced(&[
        text(said, "name").map(sysml_name),
        text(said, "type").map(|typed| format!(": {typed}")),
        text(said, "item").map(|item| format!("of {item}")),
    ]);
    match declared.as_str() {
        "" => format!("{kind} {from} to {to};"),
        _ => format!("{kind} {declared} from {from} to {to};"),
    }
}

/// `keptText`: a flow's kept text with its names following its line: each of its ends one of the connection's own
/// by name, after the line's name, or a feature of one of the line's ends, written anew where that was renamed or
/// moved. None where an end names none of those: a box gone, or another thing.
fn kept_text(kept: &str, line: &Line, ends: [&str; 2], names: [&str; 2]) -> Option<String> {
    let document = parse(kept, Language::Sysml).ok()?;
    let first = document.element(*document.elements.first()?);
    let references = first.references.iter().filter(|one| one.role == "end");
    let mut references: Vec<(&str, (usize, usize))> = references
        .map(|one| (one.text.as_str(), document.tree.span(Child::Node(one.node))))
        .collect();
    if references.len() != 2 {
        return None;
    }
    let before = [line.text("sourceChain"), line.text("targetChain")];
    let written_anew = |end: &str| -> Option<String> {
        let steps = steps_of(end);
        let is_end = |step: Option<&&str>| step.is_some_and(|step| names.contains(&bare(step)));
        if is_end(steps.first()) {
            return Some(end.to_string());
        }
        // After a name, the line's own: its name now, or none.
        if is_end(steps.get(1)) {
            let label = line.label().map(sysml_name);
            let rest = steps[1..].iter().map(|step| step.to_string());
            return Some(label.into_iter().chain(rest).collect::<Vec<_>>().join("."));
        }
        ends.iter().zip(before).find_map(|(now, was)| {
            if same_end(end, now) && steps_of(now).len() <= steps.len() {
                return Some(end.to_string());
            }
            let was = was.filter(|was| same_end(end, was)).map(steps_of)?;
            let rest = steps.get(was.len()..)?;
            Some([&steps_of(now)[..], rest].concat().join("."))
        })
    };
    references.sort_by_key(|(_, (start, _))| std::cmp::Reverse(*start));
    let mut written = kept.to_string();
    for (end, (start, stop)) in references {
        written.replace_range(start..stop, &written_anew(end)?);
    }
    Some(written)
}

/// The flows a statement carries, in its body: none, and it ends.
fn body(carried: &[String]) -> String {
    if carried.is_empty() {
        return ";".into();
    }
    let carried: Vec<String> = carried.iter().map(|text| format!("    {text}")).collect();
    format!(" {{\n{}\n}}", carried.join("\n"))
}

impl<'d> Writer<'d> {
    /// `endChain`: an end of a line as a feature chain from its context: the one kept from the text where it still
    /// leads through the same boxes, else the boxes' names, a `.` after a usage and `::` after a package or a
    /// definition; then what the kept one said past its boxes.
    fn end_chain(&self, context: Owner, end: usize, kept: Option<&str>) -> String {
        let names = &self.names;
        let around = names
            .outward(Some(end))
            .take_while(|at| Some(*at) != context);
        let mut path: Vec<usize> = around.collect();
        path.reverse();
        let steps = kept.and_then(written_steps);
        if let (Some(kept), Some(steps)) = (kept, &steps) {
            let mut said = path.iter().zip(steps);
            if steps.len() >= path.len() && said.all(|(at, step)| name_of(step) == names.name(*at))
            {
                return kept.to_string();
            }
        }
        let is_feature = |at: usize| names.sysml(at).is_none() || is_usage(names.metaclass(at));
        let mut chain = String::new();
        for (nth, at) in path.iter().enumerate() {
            if nth > 0 {
                chain += if is_feature(path[nth - 1]) { "." } else { "::" };
            }
            chain += &sysml_name(names.name(*at));
        }
        for step in steps.map_or(Vec::new(), |steps| self.tail_of(&steps, &path)) {
            chain += &format!(".{step}");
        }
        chain
    }

    /// `tailOf`: the steps of a kept chain past its boxes, which went on into the last box's type, where the boxes
    /// are no longer the ones it names; nothing where that cannot be told.
    fn tail_of<'c>(&self, steps: &[&'c str], path: &[usize]) -> Vec<&'c str> {
        let Some((&last, above)) = path.split_last() else {
            return Vec::new();
        };
        let said: Vec<String> = steps.iter().map(|step| name_of(step)).collect();
        let (names, stood) = (&self.names, said.get(above.len()));
        let end = names.name(last);
        if stood.is_some_and(|stood| stood == end) {
            return steps[path.len()..].to_vec();
        }
        if let Some(at) = said.iter().position(|step| step == end) {
            return steps[at + 1..].to_vec();
        }
        // Renamed where it stands: the boxes above it the same, and the step names no other box beside it.
        let parent = names.parent(last);
        let mut beside = parent.map_or(&[][..], |at| &names.tree.children[at]).iter();
        let is_same = above
            .iter()
            .zip(&said)
            .all(|(at, step)| names.name(*at) == step);
        let is_free = stood.is_some_and(|stood| !beside.any(|at| names.name(*at) == stood));
        match steps.len() > path.len() && is_same && is_free {
            true => steps[path.len()..].to_vec(),
            false => Vec::new(),
        }
    }

    /// `asEnd`: a member of a connection, interface or flow def that is a port, a part or an item, one of its ends.
    pub(super) fn as_end(&self, owner: Owner, at: usize, mut said: Lines) -> Lines {
        let owner = owner.and_then(|owner| self.names.metaclass(owner));
        if !owner.is_some_and(|owner| DEFINITIONS.contains(&owner)) || !self.is_end(at) {
            return said;
        }
        if let Some(first) = said.first_mut() {
            first.insert_str(0, "end ");
        }
        again(said)
    }

    fn is_end(&self, at: usize) -> bool {
        let metaclass = self.names.metaclass(at).unwrap_or("PartUsage");
        matches!(metaclass, "PortUsage" | "PartUsage" | "ItemUsage")
    }

    /// `connectionEnds`: the names of a connection's own two ends: those of its definition, where the diagram draws
    /// it with two, else SysML 2.0's.
    pub(super) fn connection_ends(&self, typed: Option<&str>) -> [String; 2] {
        let names = &self.names;
        let definition = typed.and_then(|typed| {
            let mut all = names.tree.order.iter();
            all.find(|at| {
                names
                    .metaclass(**at)
                    .is_some_and(|m| DEFINITIONS.contains(&m))
                    && sysml_name(names.name(**at)) == typed
            })
        });
        let members = definition.map_or(&[][..], |at| &names.tree.children[*at]);
        let ends: Vec<usize> = members
            .iter()
            .copied()
            .filter(|at| self.is_end(*at))
            .collect();
        match ends[..] {
            [one, other] => [one, other].map(|at| sysml_name(names.name(at))),
            _ => ["source", "target"].map(str::to_string),
        }
    }

    /// `interconnectionStatement`: `connect a.p to b.q;`, `flow of Fuel from a to b;`.
    pub(super) fn interconnection(&self, line: &Line, context: Owner, flows: Carried) -> String {
        let a = self.end_chain(context, line.from, line.text("sourceChain"));
        let b = self.end_chain(context, line.to, line.text("targetChain"));
        let name = line.label().map(sysml_name);
        let typed = line.text("type");
        let declaration = spaced(&[name.clone(), typed.map(|typed| format!(": {typed}"))]);
        let declared = match declaration.as_str() {
            "" => String::new(),
            _ => format!("{declaration} "),
        };
        let metaclass = line.metaclass().unwrap_or_default();
        match metaclass {
            "BindingConnectorAsUsage" => match name {
                None => format!("bind {a} = {b};"),
                Some(name) => format!("binding {name} bind {a} = {b};"),
            },
            "FlowUsage" | "SuccessionFlowUsage" => {
                let keyword = match metaclass {
                    "FlowUsage" => "flow",
                    _ => "succession flow",
                };
                let item = line
                    .text("item")
                    .map_or(String::new(), |item| format!("of {item} "));
                match declared.is_empty() && item.is_empty() {
                    true => format!("{keyword} {a} to {b};"),
                    false => format!("{keyword} {declared}{item}from {a} to {b};"),
                }
            }
            _ => {
                let ends = self.connection_ends(typed);
                let ends = [ends[0].as_str(), ends[1].as_str()];
                let carried = match flows {
                    Carried::Header => &[][..],
                    _ => list(line.sysml(), "flows"),
                };
                let carried = carried.iter().map(|flow| {
                    let kept = text(Some(flow), "text").filter(|_| flows == Carried::Checked);
                    let kept = kept.and_then(|kept| kept_text(kept, line, [&a, &b], ends));
                    let said = kept.unwrap_or_else(|| flow_statement(flow, ends));
                    let said = said.replace("\r\n", "\n").replace('\r', "\n");
                    said.replace('\n', "\n    ")
                });
                let body = body(&carried.collect::<Vec<_>>());
                match (metaclass, declared.as_str()) {
                    ("InterfaceUsage", "") => format!("interface {a} to {b}{body}"),
                    ("InterfaceUsage", _) => {
                        format!("interface {declared}connect {a} to {b}{body}")
                    }
                    (_, "") => format!("connect {a} to {b}{body}"),
                    _ => format!("connection {declared}connect {a} to {b}{body}"),
                }
            }
        }
    }

    /// `junctionEndsOf`: the ends of a junction, each a chain from the junction's owner.
    pub(super) fn junction_ends(&self, at: usize) -> Vec<WrittenEnd> {
        let lines = self.lines_from(at);
        lines
            .filter(|line| line.metaclass() == Some("EndFeatureMembership"))
            .map(|line| WrittenEnd {
                chain: self.end_chain(self.names.parent(at), line.to, line.text("targetChain")),
                name: line.label().map(str::to_string),
                multiplicity: line.text("multiplicity").map(str::to_string),
            })
            .collect()
    }

    /// `junctionFlowsNow`: the flows between two of the ends it has now, by their names: a flow never names what is
    /// gone.
    pub(super) fn junction_carries(&self, at: usize) -> Vec<&'d Value> {
        let has = |name: Option<&str>| {
            let mut lines = self
                .lines_from(at)
                .filter(|line| line.metaclass() == Some("EndFeatureMembership"));
            name.is_some() && lines.any(|line| line.label() == name)
        };
        let flows = list(self.names.sysml(at), "flows").iter();
        flows
            .filter(|flow| {
                let [from, to] = ["from", "to"].map(|end| text(Some(flow), end));
                from != to && has(from) && has(to)
            })
            .collect()
    }

    /// `junctionStatement`: an n-ary connection or interface, `connection hub[2] : Hub connect ([1] s ::> a.p, d ::>
    /// b.q, c.r) { flow of Fuel from s.self to d.self; }`; none for a box that is no junction.
    pub(super) fn junction(&self, at: usize) -> Option<String> {
        let metaclass = self.names.metaclass(at).filter(|m| is_junction(Some(m)))?;
        let sysml = self.names.sysml(at);
        let keyword = sysml_keyword(metaclass)?;
        let name = Some(self.names.name(at)).filter(|name| *name != keyword);
        let name = name.map(sysml_name);
        let declared = [name.clone(), text(sysml, "multiplicity").map(many)];
        let declared: String = declared.into_iter().flatten().collect();
        let declaration = spaced(&[
            (!declared.is_empty()).then_some(declared),
            text(sysml, "type").map(|typed| format!(": {typed}")),
        ]);
        let ends = self.junction_ends(at);
        // Fewer than two ends cannot be written as connected: the declaration alone.
        if ends.len() < 2 {
            return Some(match declaration.as_str() {
                "" => format!("{keyword};"),
                _ => format!("{keyword} {declaration};"),
            });
        }
        let end = |end: &WrittenEnd| {
            let name = end.name.as_deref();
            spaced(&[
                end.multiplicity.as_deref().map(many),
                name.map(|name| format!("{} ::>", sysml_name(name))),
                Some(end.chain.clone()),
            ])
        };
        let ends = ends.iter().map(end).collect::<Vec<_>>().join(", ");
        let flows = self.junction_carries(at);
        let carried = flows.iter().map(|flow| {
            let ends = ["from", "to"].map(|end| text(Some(flow), end).unwrap_or_default());
            junction_flow(flow, ends, name.as_deref())
        });
        let carried: Vec<String> = carried.collect();
        let body = body(&carried);
        Some(match (declaration.as_str(), keyword) {
            ("", "interface") => format!("interface ({ends}){body}"),
            ("", _) => format!("connect ({ends}){body}"),
            _ => format!("{keyword} {declaration} connect ({ends}){body}"),
        })
    }
}

/// `junctionFlowText`: a flow a junction carries: its text where that still names the junction's ends by their
/// names, else from its parts.
fn junction_flow(flow: &Value, ends: [&str; 2], junction: Option<&str>) -> String {
    let [from, to] = ends.map(sysml_name);
    let kept = text(Some(flow), "text").filter(|kept| {
        let name = junction.unwrap_or("junction");
        let written =
            format!("connection {name} connect ({from} ::> a, {to} ::> b, c) {{\n    {kept}\n}}");
        let Ok(document) = parse(&written, Language::Sysml) else {
            return false;
        };
        let first = document.elements.first().map(|id| document.element(*id));
        let flows = first.and_then(|first| junction_flows(&document, first));
        let read = flows.as_deref().and_then(<[Value]>::first);
        read.is_some() && ["from", "to"].map(|end| text(read, end)) == ends.map(Some)
    });
    kept.map_or_else(|| flow_statement(flow, [&from, &to]), str::to_string)
}
