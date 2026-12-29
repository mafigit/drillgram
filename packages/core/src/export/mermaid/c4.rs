//! `diagram/mermaid.ts` of the model: a view as Mermaid's C4 diagram, made fit for it first
//! (`writableAsMermaid`): what the reference refuses to write is not there any more, but for what
//! `validateDiagram` finds.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::super::checked;
use super::super::words::{filled, id, list, text, unbroken};
use crate::js::{is_space, trim};
use crate::scene::frames::sysml_keyword_of;
use crate::session::Fault;

/// Whether what follows a `#` or `&` makes it a character's code: `#?(\d+|x[0-9a-f]+|[a-z]+);`.
fn is_code(rest: &str) -> bool {
    let rest = rest.strip_prefix('#').unwrap_or(rest);
    let Some(end) = rest.find(';') else {
        return false;
    };
    let code = &rest[..end];
    let all = |of: &str, is: fn(&char) -> bool| !of.is_empty() && of.chars().all(|c| is(&c));
    let hex = |of: &str| all(of, char::is_ascii_hexdigit);
    all(code, char::is_ascii_digit)
        || all(code, char::is_ascii_alphabetic)
        || code.strip_prefix(['x', 'X']).is_some_and(hex)
}

/// Whether what follows a `<` makes it a line break: `br\s*\/?>`.
fn is_break(rest: &str) -> bool {
    let rest = rest.strip_prefix(['b', 'B']);
    let rest = rest.and_then(|rest| rest.strip_prefix(['r', 'R']));
    rest.is_some_and(|rest| {
        let rest = rest.trim_start_matches(is_space);
        rest.strip_prefix('/').unwrap_or(rest).starts_with('>')
    })
}

/// `mermaidC4Escaped`: a text written so that Mermaid reads it back as it is.
fn escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for (at, c) in text.char_indices() {
        let rest = &text[at + c.len_utf8()..];
        match c {
            '#' if is_code(rest) => out.push_str("#35;"),
            '&' if is_code(rest) => out.push_str("#38;"),
            '<' if is_break(rest) => out.push_str("#60;"),
            '\\' if rest.is_empty() => out.push_str("#92;"),
            _ => out.push(c),
        }
    }
    out
}

/// The kind each of ours is written as; a deployment node only in a deployment diagram.
fn written_as(kind: &str) -> &str {
    match kind {
        "box" => "softwareSystem",
        "code" => "component",
        "infrastructureNode" | "deploymentNode" => "container",
        other => other,
    }
}

/// A text as Mermaid can hold it, trimmed; none where nothing is left.
fn fit(text: Option<&str>) -> Option<String> {
    let said = unbroken(&text?.replace('"', "'"));
    let said = trim(&said);
    (!said.is_empty()).then(|| said.to_string())
}

/// A node's description that would read back as its instance count, `[x3]` at its end, says it in round brackets.
fn node_text(said: &str) -> String {
    let end = said.trim_end_matches(is_space);
    let count = end.strip_suffix(']').and_then(|open| {
        let at = open.rfind('[')?;
        let count = &open[at + 1..];
        let is = count.len() > 1 && count.starts_with('x') && !count.contains(']');
        is.then(|| format!("{}({count})", &open[..at]))
    });
    count.unwrap_or_else(|| said.to_string())
}

fn put(said: &mut Map<String, Value>, key: &str, text: Option<String>) {
    said.shift_remove(key);
    if let Some(text) = text {
        said.insert(key.into(), json!(text));
    }
}

/// `writableAsMermaid`: the diagram made fit for Mermaid, for an export that must not fail.
fn writable(diagram: &Value) -> Value {
    let deployment = text(diagram, "level") == Some("deployment");
    let nodes: HashSet<&str> = (list(diagram, "elements").iter())
        .filter(|e| deployment && text(e, "kind") == Some("deploymentNode"))
        .map(id)
        .collect();
    let fields = |of: &Value| of.as_object().cloned().unwrap_or_default();
    let elements = list(diagram, "elements").iter().map(|element| {
        let node = nodes.contains(id(element));
        let mut said = fields(element);
        // A box that is SysML and not UML, with its keyword before its name (`sysmlNamed`).
        let name = text(element, "name").unwrap_or_default();
        let name = match (element.get("sysml"), element.get("uml")) {
            (Some(sysml), None) => format!("{} {name}", sysml_keyword_of(sysml)),
            _ => name.to_string(),
        };
        let kind = text(element, "kind").unwrap_or_default();
        said.insert(
            "kind".into(),
            json!(if node { kind } else { written_as(kind) }),
        );
        said.insert(
            "name".into(),
            json!(fit(Some(&name)).unwrap_or_else(|| id(element).to_string())),
        );
        let description = text(element, "description");
        put(
            &mut said,
            "description",
            if node {
                fit(description.map(node_text).as_deref())
            } else {
                fit(description)
            },
        );
        put(&mut said, "technology", fit(text(element, "technology")));
        let count = text(element, "instances").filter(|_| node);
        let count = count.map(|count| json!(unbroken(&count.replace('"', "'"))));
        put(
            &mut said,
            "instances",
            crate::boxes::tidy_instances(count.as_ref()),
        );
        if deployment && text(element, "inside").is_some_and(|inside| !nodes.contains(inside)) {
            said.shift_remove("inside");
        }
        Value::Object(said)
    });
    let boundary = diagram.get("boundary").map(id);
    // Mermaid refuses a diagram with a line to a boundary, and draws none to a node.
    let drawn = |r: &&Value| {
        ["from", "to"].iter().all(|end| {
            let end = text(r, end);
            (boundary.is_none() || end != boundary) && end.is_none_or(|end| !nodes.contains(end))
        })
    };
    let relationships = list(diagram, "relationships")
        .iter()
        .filter(drawn)
        .map(|r| {
            let mut said = fields(r);
            said.shift_remove("line");
            put(&mut said, "label", fit(text(r, "label")));
            put(&mut said, "technology", fit(text(r, "technology")));
            Value::Object(said)
        });
    let mut out = Map::new();
    out.insert("level".into(), diagram["level"].clone());
    put(&mut out, "title", fit(text(diagram, "title")));
    out.insert("elements".into(), elements.collect());
    out.insert("relationships".into(), relationships.collect());
    for key in ["boundary", "enclosing"] {
        if let Some(around) = diagram.get(key) {
            let mut said = fields(around);
            let name = fit(text(around, "name")).unwrap_or_else(|| id(around).to_string());
            said.insert("name".into(), json!(name));
            out.insert(key.into(), Value::Object(said));
        }
    }
    Value::Object(out)
}

/// `call`: the arguments in quotes, those left out at the end not written, between others `""`.
fn call(name: &str, head: &[&str], optional: &[Option<&str>]) -> String {
    let last = optional
        .iter()
        .rposition(Option::is_some)
        .map_or(0, |at| at + 1);
    let mut said: Vec<String> = head.iter().map(|one| one.to_string()).collect();
    said.extend((optional[..last].iter()).map(|one| in_quotes(one.unwrap_or_default())));
    format!("{name}({})", said.join(", "))
}

fn in_quotes(text: &str) -> String {
    format!("\"{}\"", escaped(text))
}

fn element(e: &Value) -> String {
    let kind = text(e, "kind").unwrap_or_default();
    let (name, technology) = match kind {
        "person" => ("Person", false),
        "container" => ("Container", true),
        "component" => ("Component", true),
        _ => ("System", false),
    };
    let external = if super::super::words::is(e, "external") {
        "_Ext"
    } else {
        ""
    };
    let said = [text(e, "technology"), text(e, "description")];
    call(
        &format!("{name}{external}"),
        &[id(e), &in_quotes(text(e, "name").unwrap_or_default())],
        if technology { &said } else { &said[1..] },
    )
}

fn relationship(r: &Value) -> String {
    let label = in_quotes(text(r, "label").unwrap_or_default());
    let (from, to) = (text(r, "from"), text(r, "to"));
    call(
        "Rel",
        &[from.unwrap_or_default(), to.unwrap_or_default(), &label],
        &[text(r, "technology")],
    )
}

/// `serializeDeployment`: each node with what stands in it between its braces.
fn nodes(diagram: &Value) -> Vec<String> {
    let mut inside: HashMap<Option<&str>, Vec<&Value>> = HashMap::new();
    for e in list(diagram, "elements") {
        inside.entry(text(e, "inside")).or_default().push(e);
    }
    enum Next<'v> {
        Open(&'v Value, usize),
        Close(usize),
    }
    let within = |holder: Option<&str>, depth: usize| -> Vec<Next> {
        let held = inside.get(&holder).into_iter().flatten().rev();
        held.map(|e| Next::Open(e, depth)).collect()
    };
    let mut lines = Vec::new();
    let mut left = within(None, 0);
    while let Some(next) = left.pop() {
        match next {
            Next::Close(depth) => lines.push(format!("{}}}", "  ".repeat(depth))),
            Next::Open(e, depth) => {
                let indent = "  ".repeat(depth);
                if text(e, "kind") != Some("deploymentNode") {
                    lines.push(format!("{indent}{}", element(e)));
                    continue;
                }
                let count = text(e, "instances").map(|count| format!("[x{count}]"));
                let said = [text(e, "description"), count.as_deref()];
                let said: Vec<&str> = said.into_iter().flatten().collect();
                let description = (!said.is_empty()).then(|| said.join(" "));
                let name = in_quotes(text(e, "name").unwrap_or_default());
                let node = call(
                    "Deployment_Node",
                    &[id(e), &name],
                    &[text(e, "technology"), description.as_deref()],
                );
                lines.push(format!("{indent}{node} {{"));
                left.push(Next::Close(depth));
                left.extend(within(Some(id(e)), depth + 1));
            }
        }
    }
    lines
}

/// A boundary around its lines.
fn block(around: &Value, inside: Vec<String>) -> Vec<String> {
    let name = match text(around, "kind") {
        Some("softwareSystem") => "System_Boundary",
        _ => "Container_Boundary",
    };
    let said = in_quotes(text(around, "name").unwrap_or_default());
    let mut lines = vec![format!("{name}({}, {said}) {{", id(around))];
    lines.extend(inside.into_iter().map(|line| format!("  {line}")));
    lines.push("}".into());
    lines
}

/// The elements, the members of the boundary together where the first of them stands, inside it.
fn elements(diagram: &Value) -> Vec<String> {
    let all = list(diagram, "elements");
    let members = |key: &str| -> HashSet<&str> {
        let around = diagram.get(key);
        let ids = around.map_or(&[][..], |around| list(around, "members"));
        ids.iter().filter_map(Value::as_str).collect()
    };
    let (boundary, enclosing) = (diagram.get("boundary"), diagram.get("enclosing"));
    let (held, around) = (members("boundary"), members("enclosing"));
    let of = |ids: &HashSet<&str>| -> Vec<String> {
        all.iter()
            .filter(|e| ids.contains(id(e)))
            .map(element)
            .collect()
    };
    let mut blocks = boundary.map(|boundary| {
        let inner = block(boundary, of(&held));
        match enclosing {
            Some(enclosing) => block(enclosing, [of(&around), inner].concat()),
            None => inner,
        }
    });
    let mut lines = Vec::new();
    for e in all {
        if held.contains(id(e)) || around.contains(id(e)) {
            lines.extend(blocks.take().into_iter().flatten());
        } else {
            lines.push(element(e));
        }
    }
    lines.extend(blocks.into_iter().flatten());
    lines
}

/// `mermaidFormat.serialize(writableAsMermaid(diagram))`.
pub(in crate::export) fn write(diagram: &Value) -> Result<String, Fault> {
    let diagram = writable(diagram);
    checked(&diagram)?;
    let (header, elements) = match text(&diagram, "level") {
        Some("deployment") => ("C4Deployment", nodes(&diagram)),
        Some("container") => ("C4Container", elements(&diagram)),
        Some("component") => ("C4Component", elements(&diagram)),
        _ => ("C4Context", elements(&diagram)),
    };
    let title = filled(&diagram, "title").map(|title| format!("title {}", escaped(title)));
    let lines = list(&diagram, "relationships").iter().map(relationship);
    let lines = title.into_iter().chain(elements).chain(lines);
    let lines: String = lines.map(|line| format!("  {line}\n")).collect();
    Ok(format!("{header}\n{lines}"))
}
