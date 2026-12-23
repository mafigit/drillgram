//! OCL asked for on its own, for the differential against the reference (`ocl.spec.ts`): a text read,
//! an expression worked out on a workspace, a workspace's constraints checked.

use serde::Deserialize;
use serde_json::{Value as Json, json};

use super::check::check_constraints;
use super::limits::Stop;
use super::objects::{Host, World};
use super::parse::{
    Context, Document, Id, Item, Node, Problem, Unread, Variable, parse_document, parse_expression,
};
use super::value::Value;
use crate::from_text::from_text;
use crate::model::Workspace;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Question {
    Parse {
        text: String,
    },
    Expression {
        text: String,
    },
    Check {
        workspace: Box<Workspace>,
    },
    Evaluate {
        workspace: Box<Workspace>,
        world: String,
        asks: Vec<Ask>,
    },
}

#[derive(Deserialize)]
struct Ask {
    expression: String,
    #[serde(default, rename = "self")]
    of: Option<String>,
}

fn unported(stop: Stop) -> Json {
    json!({ "unported": stop.0 })
}

fn error(at: &Problem) -> Json {
    json!({ "message": at.message, "line": at.line, "column": at.column, "offset": at.offset })
}

/// `{ok: true, value}` or `{ok: false, error}` as the reference parses, or `{unported}`.
fn parsed(read: Result<String, Unread>) -> String {
    match read {
        Ok(value) => format!(r#"{{"ok":true,"value":{value}}}"#),
        Err(Unread::Problem(at)) => json!({ "ok": false, "error": error(&at) }).to_string(),
        Err(Unread::Stop(stop)) => unported(stop).to_string(),
    }
}

fn evaluated(host: &Host, world: World, ask: &Ask) -> Result<Json, Stop> {
    let (document, expression) = match parse_expression(&ask.expression) {
        Ok(read) => read,
        Err(Unread::Problem(at)) => return Ok(json!({ "error": error(&at) })),
        Err(Unread::Stop(stop)) => return Err(stop),
    };
    let of = ask
        .of
        .as_deref()
        .and_then(|id| host.by_id(world, id))
        .map_or(Value::Null, Value::Object);
    let value = host.run(&document, expression, of, &[], world, 0)?;
    let said = host.print(&value)?;
    Ok(match host.truth(&value)? {
        Ok(truth) => json!({ "value": said, "truth": truth }),
        Err(reason) => json!({ "value": said, "truth": "undecided", "reason": reason }),
    })
}

/// A question of OCL (`{op, …}`) to its answer, as `js/index.ts` says them (`CoreOcl`).
pub fn ocl_json(input: &str) -> String {
    let question: Question = match from_text(input) {
        Ok(question) => question,
        Err(error) => {
            return json!({ "error": format!("the request is no question of OCL: {error}") })
                .to_string();
        }
    };
    match question {
        Question::Parse { text } => {
            parsed(parse_document(&text).map(|document| contexts_json(&document)))
        }
        Question::Expression { text } => {
            parsed(parse_expression(&text).map(|(document, id)| expression_json(&document, id)))
        }
        Question::Check { workspace } => match check_constraints(&workspace) {
            Ok(checks) => Json::Array(checks).to_string(),
            Err(stop) => unported(stop).to_string(),
        },
        Question::Evaluate {
            workspace,
            world,
            asks,
        } => {
            let world = match world.as_str() {
                "elements" => World::Elements,
                _ => World::Instances,
            };
            // Each on its own, so that one that takes too long takes nothing from the next.
            let said = asks.iter().map(|ask| {
                let host = Host::new(&workspace);
                host.and_then(|host| evaluated(&host, world, ask))
                    .unwrap_or_else(unported)
            });
            Json::Array(said.collect()).to_string()
        }
    }
}

// ---------------------------------------------------------------------------------------------
// What was read, as the reference's nodes are.

fn quoted(said: &str) -> String {
    Json::from(said).to_string()
}

fn variable(declared: &Variable) -> String {
    let of_type = declared
        .of_type
        .as_ref()
        .map_or(String::new(), |of| format!(r#","type":{}"#, quoted(of)));
    format!(r#""name":{}{of_type}"#, quoted(&declared.name))
}

fn variables(all: &[Variable]) -> String {
    let all: Vec<String> = all
        .iter()
        .map(|one| format!("{{{}}}", variable(one)))
        .collect();
    format!("[{}]", all.join(","))
}

fn contexts_json(document: &Document) -> String {
    let of = |context: &Context| {
        let mut fields = Vec::new();
        if let Some(name) = &context.classifier {
            fields.push(format!(r#""classifier":{}"#, quoted(name)));
        }
        if let Some(name) = &context.besides_self {
            fields.push(format!(r#""self":{}"#, quoted(name)));
        }
        if let Some(operation) = &context.operation {
            let returns = operation.return_type.as_ref().map_or(String::new(), |of| {
                format!(r#","returnType":{}"#, quoted(of))
            });
            fields.push(format!(
                r#""operation":{{"name":{},"parameters":{}{returns}}}"#,
                quoted(&operation.name),
                variables(&operation.parameters)
            ));
        }
        if let Some((name, of_type)) = &context.property {
            fields.push(format!(
                r#""property":{{"name":{},"type":{}}}"#,
                quoted(name),
                quoted(of_type)
            ));
        }
        let clauses: Vec<String> = context
            .clauses
            .iter()
            .map(|clause| {
                let mut fields = vec![format!(r#""kind":"{}""#, clause.kind.said())];
                if let Some(name) = &clause.name {
                    fields.push(format!(r#""name":{}"#, quoted(name)));
                }
                if let Some(parameters) = &clause.parameters {
                    fields.push(format!(r#""parameters":{}"#, variables(parameters)));
                }
                if let Some(of_type) = &clause.of_type {
                    fields.push(format!(r#""type":{}"#, quoted(of_type)));
                }
                let source = quoted(document.text(clause.expression));
                fields.push(format!(
                    r#""expression":{},"source":{source}"#,
                    expression_json(document, clause.expression)
                ));
                format!("{{{}}}", fields.join(","))
            })
            .collect();
        fields.push(format!(r#""clauses":[{}]"#, clauses.join(",")));
        format!("{{{}}}", fields.join(","))
    };
    let contexts: Vec<String> = document.contexts.iter().map(of).collect();
    format!(r#"{{"contexts":[{}]}}"#, contexts.join(","))
}

/// A node with those in it, written from a list of what is still to write: a chain of operators is
/// as deep as it is long.
fn expression_json(document: &Document, root: Id) -> String {
    enum Rest {
        Said(String),
        Node(Id),
    }
    use Rest::{Node as Inner, Said};
    let mut out = String::new();
    let mut rest = vec![Inner(root)];
    while let Some(next) = rest.pop() {
        let id = match next {
            Said(text) => {
                out.push_str(&text);
                continue;
            }
            Inner(id) => id,
        };
        let mut parts = Vec::new();
        let mut say = |text: String| parts.push(Said(text));
        let literal = |value: Json, of_type: &str| {
            format!(r#"{{"node":"literal","value":{value},"type":"{of_type}""#)
        };
        let marked = |pre: bool| if pre { r#","pre":true"# } else { "" };
        let list = |parts: &mut Vec<Rest>, ids: &[Id]| {
            for (at, id) in ids.iter().enumerate() {
                if at > 0 {
                    parts.push(Said(",".into()));
                }
                parts.push(Inner(*id));
            }
        };
        match document.node(id) {
            Node::Integer(n) => say(literal(json!(whole(*n)), "Integer")),
            Node::Real(n) => say(literal(json!(whole(*n)), "Real")),
            Node::Text(said) => say(literal(json!(&**said), "String")),
            Node::Boolean(b) => say(literal(json!(b), "Boolean")),
            Node::Null => say(literal(Json::Null, "OclVoid")),
            Node::Invalid => say(literal(Json::Null, "OclInvalid")),
            Node::Variable { name, pre } => say(format!(
                r#"{{"node":"variable","name":{}{}"#,
                quoted(name),
                marked(*pre)
            )),
            Node::Enum(path) => {
                let path: Vec<&str> = path.iter().map(|one| &**one).collect();
                say(format!(r#"{{"node":"enum","path":{}"#, json!(path)));
            }
            Node::Property { source, name, pre } => {
                say(r#"{"node":"property","source":"#.into());
                parts.push(Inner(*source));
                parts.push(Said(format!(r#","name":{}{}"#, quoted(name), marked(*pre))));
            }
            Node::Call {
                source,
                name,
                args,
                pre,
            } => {
                say(r#"{"node":"call","source":"#.into());
                parts.push(match source {
                    Some(source) => Inner(*source),
                    None => Said(r#"{"node":"variable","name":"self","text":"self"}"#.into()),
                });
                parts.push(Said(format!(r#","name":{},"args":["#, quoted(name))));
                list(&mut parts, args);
                let implicit = if source.is_none() {
                    r#","implicit":true"#
                } else {
                    ""
                };
                parts.push(Said(format!("]{}{implicit}", marked(*pre))));
            }
            Node::Arrow { source, name, args } => {
                say(r#"{"node":"arrow","source":"#.into());
                parts.push(Inner(*source));
                parts.push(Said(format!(r#","name":{},"args":["#, quoted(name))));
                list(&mut parts, args);
                parts.push(Said("]".into()));
            }
            Node::Iterator {
                source,
                name,
                variables: declared,
                accumulator,
                body,
            } => {
                say(r#"{"node":"iterator","source":"#.into());
                parts.push(Inner(*source));
                parts.push(Said(format!(
                    r#","name":{},"variables":{}"#,
                    quoted(name),
                    variables(declared)
                )));
                if let Some((declared, init)) = accumulator {
                    parts.push(Said(format!(
                        r#","accumulator":{{{},"init":"#,
                        variable(declared)
                    )));
                    parts.push(Inner(*init));
                    parts.push(Said("}".into()));
                }
                parts.push(Said(r#","body":"#.into()));
                parts.push(Inner(*body));
            }
            Node::Unary { not, operand } => {
                let op = if *not { "not" } else { "-" };
                say(format!(r#"{{"node":"unary","op":"{op}","operand":"#));
                parts.push(Inner(*operand));
            }
            Node::Binary { op, left, right } => {
                say(format!(r#"{{"node":"binary","op":"{}","left":"#, op.said()));
                parts.push(Inner(*left));
                parts.push(Said(r#","right":"#.into()));
                parts.push(Inner(*right));
            }
            Node::If {
                condition,
                then,
                otherwise,
            } => {
                say(r#"{"node":"if","condition":"#.into());
                parts.push(Inner(*condition));
                parts.push(Said(r#","then":"#.into()));
                parts.push(Inner(*then));
                parts.push(Said(r#","else":"#.into()));
                parts.push(Inner(*otherwise));
            }
            Node::Let {
                variables: declared,
                body,
            } => {
                say(r#"{"node":"let","variables":["#.into());
                defined(&mut parts, declared, "init");
                parts.push(Said(r#"],"body":"#.into()));
                parts.push(Inner(*body));
            }
            Node::Collection { kind, items } => {
                say(format!(
                    r#"{{"node":"collection","kind":"{}","items":["#,
                    kind.said()
                ));
                for (at, item) in items.iter().enumerate() {
                    let comma = if at > 0 { "," } else { "" };
                    match item {
                        Item::One(item) => {
                            parts.push(Said(format!(r#"{comma}{{"item":"#)));
                            parts.push(Inner(*item));
                        }
                        Item::Range(from, to) => {
                            parts.push(Said(format!(r#"{comma}{{"from":"#)));
                            parts.push(Inner(*from));
                            parts.push(Said(r#","to":"#.into()));
                            parts.push(Inner(*to));
                        }
                    }
                    parts.push(Said("}".into()));
                }
                parts.push(Said("]".into()));
            }
            Node::Tuple(declared) => {
                say(r#"{"node":"tuple","parts":["#.into());
                defined(&mut parts, declared, "value");
                parts.push(Said("]".into()));
            }
        }
        parts.push(Said(format!(r#","text":{}}}"#, quoted(document.text(id)))));
        rest.extend(parts.into_iter().rev());
    }
    return out;

    fn defined(parts: &mut Vec<Rest>, all: &[(Variable, Id)], key: &str) {
        for (at, (declared, value)) in all.iter().enumerate() {
            let comma = if at > 0 { "," } else { "" };
            parts.push(Said(format!(r#"{comma}{{{},"{key}":"#, variable(declared))));
            parts.push(Inner(*value));
            parts.push(Said("}".into()));
        }
    }
}

/// A number as `JSON.stringify` writes it: a whole one without its point, null where there is none.
fn whole(n: f64) -> Json {
    from_text(&crate::js::number_string(n)).unwrap_or(Json::Null)
}
