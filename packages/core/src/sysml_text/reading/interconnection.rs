//! The interconnection view read from SysML v2 text (`importInterconnection.ts`, SysML 4/10):
//! connections, interfaces, bindings and flows as lines, n-ary ones as a junction with its ends.

use serde_json::{Map, Value, json};

use super::{Fields, Line, trimmed_start};
use crate::js;
use crate::sysml_data::{self, between, dots_closed};
use crate::sysml_text::cst::{Child, Kind, NodeId};
use crate::sysml_text::document::{Document, Element, ElementId, Reference};

/// The id of the box an element of the text is; none for no box.
type IdOf<'a> = &'a dyn Fn(ElementId) -> Option<String>;

fn is_flow(metaclass: &str) -> bool {
    matches!(metaclass, "FlowUsage" | "SuccessionFlowUsage")
}

/// `nodesOf`: the nodes of these kinds right in an element.
fn nodes_of(document: &Document, element: &Element, kinds: &[&str]) -> Vec<NodeId> {
    let tree = &document.tree;
    tree.child_nodes(element.node)
        .filter(|id| kinds.contains(&tree.node(*id).kind))
        .collect()
}

/// The children of a node but the tokens of these kinds.
fn children_but(document: &Document, id: NodeId, kinds: &[Kind]) -> Vec<Child> {
    let tree = &document.tree;
    let children = tree.node(id).children.iter().copied();
    children
        .filter(|child| match child {
            Child::Token(at) => !kinds.contains(&tree.token(*at).kind),
            Child::Node(_) => true,
        })
        .collect()
}

/// `bareEnd`: an end that says its chain alone.
fn is_bare_end(document: &Document, id: NodeId) -> bool {
    matches!(
        children_but(document, id, &[Kind::Whitespace])[..],
        [Child::Node(_)]
    )
}

fn significant(document: &Document, id: NodeId) -> Vec<Child> {
    children_but(document, id, &[Kind::Whitespace, Kind::Comment])
}

fn is_node(document: &Document, child: Option<&Child>, kind: &str) -> bool {
    matches!(child, Some(Child::Node(id)) if document.tree.node(*id).kind == kind)
}

fn is_token(document: &Document, child: Option<&Child>, fits: impl Fn(Kind, &str) -> bool) -> bool {
    let tree = &document.tree;
    matches!(child, Some(Child::Token(at)) if fits(tree.token(*at).kind, tree.token_text(*at)))
}

/// `namedEnd`: a chain with at most a multiplicity and a name of its own before it, `[1] s ::> a.x`.
fn is_named_end(document: &Document, id: NodeId) -> bool {
    let parts = significant(document, id);
    let mut at = usize::from(is_node(document, parts.first(), "Multiplicity"));
    if is_token(document, parts.get(at), |kind, _| kind == Kind::Name)
        && is_token(document, parts.get(at + 1), |_, text| text == "::>")
    {
        at += 2;
    }
    parts.len() == at + 1 && !is_token(document, parts.get(at), |kind, _| kind != Kind::Name)
}

/// `/^'(.*)'$/`: a name without its quotes, its escapes kept.
fn unquoted(name: &str) -> &str {
    between(name, '\'', '\'').unwrap_or(name)
}

/// `WrittenEnd`: an end's name and multiplicity of its own.
#[derive(Default)]
pub struct Written {
    pub name: Option<String>,
    pub multiplicity: Option<String>,
}

/// `writtenEnds`: the ends of a connection written in brackets, in order.
pub fn written_ends(document: &Document, element: &Element) -> Vec<Written> {
    let tree = &document.tree;
    let read = |end: NodeId| {
        let parts = significant(document, end);
        let many = (parts.iter()).find(|part| is_node(document, Some(part), "Multiplicity"));
        let sign =
            (parts.iter()).position(|part| is_token(document, Some(part), |_, text| text == "::>"));
        let name = sign.filter(|at| *at > 0).map(|at| parts[at - 1]);
        let many = many.map(|many| {
            let printed = tree.print(*many);
            let text = js::trim(&printed);
            dots_closed(js::trim(between(text, '[', ']').unwrap_or(text)))
        });
        Written {
            name: match name {
                Some(Child::Token(at)) => Some(unquoted(tree.token_text(at)).to_string()),
                _ => None,
            },
            multiplicity: many.filter(|many| !many.is_empty()),
        }
    };
    let ends = nodes_of(document, element, &["ConnectorEnd"]);
    ends.into_iter().map(read).collect()
}

fn ends_of(element: &Element) -> Vec<&Reference> {
    let references = element.references.iter();
    references.filter(|one| one.role == "end").collect()
}

/// What `saysOnly` takes besides a statement of two ends.
#[derive(Clone, Copy, PartialEq)]
enum Of {
    /// A line of its own.
    Line,
    /// A flow or a message in a connection's body.
    Carried,
    /// A connection of any number of ends, each with a name and a multiplicity of its own.
    Junction,
}

/// `saysOnly`: no more than a name, a type, a flow's item and ends that are chains alone.
fn says_only(document: &Document, element: &Element, of: Of) -> bool {
    let messages = nodes_of(document, element, &["MessageEvent"]);
    let kinds: &[&str] = if of == Of::Carried {
        &["ConnectorEnd", "FlowEnd", "MessageEvent"]
    } else {
        &["ConnectorEnd", "FlowEnd"]
    };
    let ends = nodes_of(document, element, kinds);
    let junction = of == Of::Junction;
    let count = if junction { ends.len() } else { 2 };
    let typing = element.references.iter().filter(|r| r.role == "typing");
    (of == Of::Carried || messages.is_empty())
        && ends.len() == count
        && (junction || ends.iter().all(|end| is_bare_end(document, *end)))
        && element.short_name.is_none()
        && element.visibility.is_none()
        && element.membership.is_none()
        && !element.after_then
        && (junction || element.multiplicity.is_none())
        && element.value.is_none()
        && element.modifiers.direction.is_none()
        && !element.modifiers.any_flag()
        && ends_of(element).len() == count
        && typing.count() <= 1
        && element.references.iter().all(|one| {
            one.role == "end"
                || (one.role == "typing" && !one.conjugated)
                || (is_flow(element.metaclass) && one.role == "payload")
        })
}

/// `isCarried`: a flow or a message that says no more than a flow a connection carries keeps.
fn is_carried(document: &Document, id: ElementId) -> bool {
    let member = document.element(id);
    member.metaclass == "FlowUsage"
        && member.members.is_empty()
        && says_only(document, member, Of::Carried)
}

/// `isLineStatement`.
fn is_line(document: &Document, element: &Element) -> bool {
    let carries = matches!(element.metaclass, "ConnectionUsage" | "InterfaceUsage");
    let mut members = element.members.iter();
    sysml_data::is_interconnection_line(Some(element.metaclass))
        && members.all(|id| carries && is_carried(document, *id))
        && says_only(document, element, Of::Line)
}

/// `isJunctionStatement`: a connection or an interface of more than two ends that says no more than
/// its junction keeps.
pub fn is_junction(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    let ends = nodes_of(document, element, &["ConnectorEnd"]);
    sysml_data::is_junction(Some(element.metaclass))
        && ends.len() > 2
        && ends.iter().all(|end| is_named_end(document, *end))
        && junction_flows(document, element).is_some()
        && says_only(document, element, Of::Junction)
}

/// `stepsOf`: a chain's steps as written, `a.'b c'.d`.
pub fn steps_of(chain: &str) -> Vec<&str> {
    let bytes = chain.as_bytes();
    let mut steps = Vec::new();
    let mut at = 0;
    while at < chain.len() {
        let rest = &chain[at..];
        let end = if bytes[at] == b'\'' {
            quoted(rest)
        } else {
            rest.find(|c| c == '.' || c == '\'' || js::is_space(c))
                .or(Some(rest.len()))
        };
        match end {
            Some(end) if end > 0 => {
                steps.push(&rest[..end]);
                at += end;
            }
            _ => at += rest.chars().next().map_or(1, char::len_utf8),
        }
    }
    steps
}

/// How long the name in quotes at the start of a text is; none where they do not close.
pub fn quoted(text: &str) -> Option<usize> {
    let mut chars = text.char_indices().skip(1);
    while let Some((at, c)) = chars.next() {
        match c {
            '\'' => return Some(at + 1),
            // `\\.`: a backslash before a line end escapes nothing, and is itself no letter.
            '\\' => {
                let (_, escaped) = chars.next()?;
                if matches!(escaped, '\n' | '\r' | '\u{2028}' | '\u{2029}') {
                    return None;
                }
            }
            _ => {}
        }
    }
    None
}

/// The steps of an end after the connection's own name, `hub.s.fuel`.
fn own_steps<'t>(chain: &'t str, connection: Option<&str>) -> Vec<&'t str> {
    let steps = steps_of(chain);
    if steps.len() > 1 && connection == Some(unquoted(steps[0])) {
        steps[1..].to_vec()
    } else {
        steps
    }
}

/// `itemOf`: what a flow carries, as written after `of`.
fn item_of(document: &Document, element: &Element) -> Option<String> {
    let payload = *nodes_of(document, element, &["Payload"]).first()?;
    let printed = document.tree.print(Child::Node(payload));
    // `/^\s*of\b/`
    let start = trimmed_start(&printed).unwrap_or(&printed);
    let rest = start.strip_prefix("of");
    let rest = rest.filter(|rest| !rest.starts_with(super::is_word));
    Some(rest.unwrap_or(&printed).to_string())
}

fn type_of(element: &Element) -> Option<&str> {
    element.reference("typing").map(|one| one.text.as_str())
}

/// `flowParts`: what a flow or a message in a body says.
fn flow_parts(document: &Document, id: ElementId) -> Fields {
    let member = document.element(id);
    let messages = nodes_of(document, member, &["MessageEvent"]);
    let kind = if messages.is_empty() {
        "flow"
    } else {
        "message"
    };
    let mut parts = Map::new();
    parts.insert("kind".into(), json!(kind));
    let item = item_of(document, member).map(|item| js::trim(&item).to_string());
    let said = [
        ("name", member.name.clone()),
        ("type", type_of(member).map(str::to_string)),
        ("item", item),
        ("text", Some(document.text_of(id).to_string())),
    ];
    for (key, value) in said {
        if let Some(value) = value {
            parts.insert(key.into(), Value::String(value));
        }
    }
    parts
}

/// `junctionFlows`: the flows in the body of an n-ary connection, each between two of its ends by
/// their names; none where a member is anything else.
pub fn junction_flows(document: &Document, element: &Element) -> Option<Vec<Value>> {
    let written = written_ends(document, element);
    let names: Vec<&str> = written
        .iter()
        .filter_map(|one| one.name.as_deref())
        .collect();
    let mut flows = Vec::new();
    for id in &element.members {
        let member = document.element(*id);
        if !is_carried(document, *id) || !nodes_of(document, member, &["MessageEvent"]).is_empty() {
            return None;
        }
        let ends: Vec<&str> = ends_of(member)
            .into_iter()
            .map(|end| {
                let steps = own_steps(&end.text, element.name.as_deref());
                let first = steps.first().map(|step| unquoted(step));
                first.filter(|first| names.contains(first))
            })
            .collect::<Option<_>>()?;
        if ends[0] == ends[1] {
            return None;
        }
        let mut flow = flow_parts(document, *id);
        flow.insert("from".into(), json!(ends[0]));
        flow.insert("to".into(), json!(ends[1]));
        flows.push(Value::Object(flow));
    }
    Some(flows)
}

/// `endBox`: the innermost box of a chain, each step a box that stands in the step before; none
/// where its first step is no box.
fn end_box(document: &Document, reference: &Reference, id_of: IdOf) -> Option<String> {
    let within = |id: ElementId, owner: ElementId| {
        let mut at = document.element(id).owner;
        while let Some(here) = at {
            if here == owner {
                return true;
            }
            at = document.element(here).owner;
        }
        false
    };
    let mut found = None;
    let mut before = None;
    for step in document.steps_to(reference, &|one| id_of(one).is_some()) {
        let Some((step, id)) = step.and_then(|step| Some((step, id_of(step)?))) else {
            break;
        };
        if before.is_some_and(|before| !within(step, before)) {
            break;
        }
        found = Some(id);
        before = Some(step);
    }
    found
}

/// `sameEnd`: two ends on one chain: the same, or one a feature of the other.
pub fn same_end(a: &str, b: &str) -> bool {
    let (one, other) = (steps_of(a), steps_of(b));
    let shorter = one.len().min(other.len());
    shorter > 0 && one[..shorter] == other[..shorter]
}

/// `connectionEndNames`: the names a flow in a connection's body names its ends by.
fn end_names(document: &Document, element: &Element) -> [String; 2] {
    let definition = element
        .reference("typing")
        .and_then(|typing| document.resolve(typing));
    let members = definition.map_or(&[][..], |id| &document.element(id).members);
    let ends: Vec<&String> = members
        .iter()
        .map(|id| document.element(*id))
        .filter(|member| member.modifiers.is_end)
        .filter_map(|member| member.name.as_ref())
        .collect();
    match ends[..] {
        [one, other] => [one.clone(), other.clone()],
        _ => ["source".to_string(), "target".to_string()],
    }
}

/// `carried`: a flow or a message in a connection's body as the line keeps it; none for one that
/// runs between other ends.
fn carried(
    document: &Document,
    id: ElementId,
    ends: [(&str, &str); 2],
    connection: Option<&str>,
) -> Option<Value> {
    let said = ends_of(document.element(id));
    let at = |end: &Reference, (chain, name): (&str, &str)| {
        same_end(&end.text, chain) || own_steps(&end.text, connection).first() == Some(&name)
    };
    let [source, target] = ends;
    let forwards = at(said[0], source) && at(said[1], target);
    if !forwards && !(at(said[0], target) && at(said[1], source)) {
        return None;
    }
    let mut flow = flow_parts(document, id);
    if !forwards {
        flow.insert("isReversed".into(), json!(true));
    }
    Some(Value::Object(flow))
}

/// `readInterconnection`: a statement of the text as the line it is; none where the text says more
/// than a line keeps, or an end is no box.
pub fn read(document: &Document, id: ElementId, id_of: IdOf) -> Option<Line> {
    let element = document.element(id);
    if !is_line(document, element) {
        return None;
    }
    let ends = ends_of(element);
    let (source, target) = (ends[0], ends[1]);
    let from = end_box(document, source, id_of);
    let to = end_box(document, target, id_of);
    let (from, to) = (from?, to?);
    let names = end_names(document, element);
    let known = [
        (source.text.as_str(), names[0].as_str()),
        (target.text.as_str(), names[1].as_str()),
    ];
    let flows: Option<Vec<Value>> = element
        .members
        .iter()
        .map(|member| carried(document, *member, known, element.name.as_deref()))
        .collect();
    let sysml = sysml_data::tidy_connection(Some(&json!({
        "metaclass": element.metaclass,
        "sourceChain": source.text,
        "targetChain": target.text,
        "type": type_of(element),
        "item": item_of(document, element),
        "flows": flows?,
    })))?;
    Some(Line {
        label: element.name.clone(),
        ..Line::of(from, to, sysml)
    })
}

/// `junctionEnds` and `junctionLines`: the lines from a junction to its ends, in the order of the
/// text; none where an end is no box.
pub fn junction_lines(
    document: &Document,
    id: ElementId,
    junction: &str,
    id_of: IdOf,
) -> Option<Vec<Line>> {
    let element = document.element(id);
    let ends: Vec<(&Reference, Option<String>)> = ends_of(element)
        .into_iter()
        .map(|end| (end, end_box(document, end, id_of)))
        .collect();
    let mut written = written_ends(document, element).into_iter();
    ends.into_iter()
        .map(|(end, to)| {
            let written = written.next().unwrap_or_default();
            let mut sysml = json!({ "metaclass": "EndFeatureMembership", "targetChain": end.text });
            if let Some(many) = written.multiplicity {
                sysml["multiplicity"] = many.into();
            }
            Some(Line {
                label: written.name,
                ..Line::of(junction.to_string(), to?, sysml)
            })
        })
        .collect()
}
