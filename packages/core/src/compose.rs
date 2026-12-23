//! Containers from a Docker Compose file (J100), and what differs between the file and the model:
//! `packages/model/src/diagram/compose.ts`, read only. The file is read by `yaml.rs`, which reads
//! the part of YAML such files are written in and says where one goes beyond it.

use serde_json::{Value, json};

use crate::js;
use crate::model::{ModelObject, Workspace};
use crate::yaml::{Node, Unread, Yaml, read};

/// Why a file is not compared: the reference's words, or what the core does not read.
#[derive(Debug, PartialEq)]
pub(crate) enum NoCompose {
    Refused(String),
    Unported(String),
}

impl From<Unread> for NoCompose {
    fn from(unread: Unread) -> NoCompose {
        NoCompose::Unported(format!(
            "a Compose file with {}, which the core does not read: line {}",
            unread.what, unread.line
        ))
    }
}

type Read<T> = Result<T, NoCompose>;

/// `DiagramFormatError` with its line, as the agent's tool says it.
fn refused<T>(line: usize, words: impl std::fmt::Display) -> Read<T> {
    Err(NoCompose::Refused(format!("Line {line}: {words}")))
}

/// One service of a Compose file, as the model takes it.
struct Service {
    name: String,
    technology: Option<String>,
    description: Option<String>,
    depends_on: Vec<String>,
    line: usize,
}

const DESCRIPTION_LABELS: [&str; 2] = [
    "org.opencontainers.image.description",
    "com.drillgram.description",
];

/// `asText`: a text or a number, trimmed; nothing for all else. `line`: the service's, for a block
/// text, whose words the reader does not have.
fn as_text(value: Option<&Yaml>, line: usize) -> Read<String> {
    Ok(match value {
        Some(Yaml::Text(text)) => js::trim(text).to_string(),
        Some(Yaml::Number(n)) => js::number_string(*n),
        Some(Yaml::Block) => {
            let what = "a block text where the comparison reads one";
            return Err(Unread { what, line }.into());
        }
        _ => String::new(),
    })
}

fn is_hex(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_hexdigit())
}

fn is_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// `imageTechnology`: an image as C4 says a technology, without its registry and digest, and
/// without the tag "latest".
pub(crate) fn image_technology(image: &str) -> String {
    let mut rest = js::trim(image);
    // /@sha256:[0-9a-f]+$/i, then /@[\w.+-]+:[0-9a-f]+$/i.
    if let Some((before, digest)) = rest.rsplit_once('@')
        && let Some((kind, digits)) = digest.split_once(':')
        && kind.eq_ignore_ascii_case("sha256")
        && is_hex(digits)
    {
        rest = before;
    }
    if let Some((before, digest)) = rest.rsplit_once('@')
        && let Some((kind, digits)) = digest.split_once(':')
        && !kind.is_empty()
        && kind
            .bytes()
            .all(|b| is_word(b) || matches!(b, b'.' | b'+' | b'-'))
        && is_hex(digits)
    {
        rest = before;
    }
    if let Some((registry, image)) = rest.split_once('/')
        && (registry.contains(['.', ':']) || registry == "localhost")
    {
        rest = image;
    }
    rest = rest.strip_prefix("library/").unwrap_or(rest);
    rest.strip_suffix(":latest").unwrap_or(rest).to_string()
}

/// `looksLikeImage`: whether a technology looks like an image or a build of a Compose file.
fn looks_like_image(technology: &str) -> bool {
    if let Some(folder) = technology.strip_prefix("build: ") {
        return !folder.is_empty() && !folder.contains(js::is_space);
    }
    // /^[a-z0-9][a-z0-9._\-/]*(:[\w.\-]+)?$/
    let (name, tag) = match technology.split_once(':') {
        Some((name, tag)) => (name, Some(tag)),
        None => (technology, None),
    };
    let small = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    let fits = |b: u8| small(b) || matches!(b, b'.' | b'_' | b'-' | b'/');
    name.bytes().next().is_some_and(small)
        && name.bytes().all(fits)
        && tag.is_none_or(|tag| {
            let fits = |b: u8| is_word(b) || matches!(b, b'.' | b'-');
            !tag.is_empty() && tag.bytes().all(fits)
        })
}

/// `label`: a label of a service, from a map or from a list of `key=value`.
fn label(labels: Option<&Yaml>, key: &str, line: usize) -> Read<Option<String>> {
    let said = |text: &str| Some(js::trim(text).to_string()).filter(|text| !text.is_empty());
    match labels {
        Some(Yaml::List(items)) => {
            for item in items {
                let item = as_text(Some(item), line)?;
                let (name, value) = item.split_once('=').unwrap_or((&item, ""));
                if name == key {
                    return Ok(said(value));
                }
            }
            Ok(None)
        }
        Some(labels) => Ok(said(&as_text(labels.get(key), line)?)),
        None => Ok(None),
    }
}

/// `readCompose`: the services of a file.
fn read_compose(text: &str) -> Read<Vec<Service>> {
    const NO_MAP: &str = "A Compose file is a map with \"services\"";
    let Some(top) = read(text)? else {
        return refused(1, NO_MAP);
    };
    let Some(pairs) = &top.pairs else {
        return refused(top.line, NO_MAP);
    };
    let is_services = |key: &Yaml| matches!(key, Yaml::Text(name) if name == "services");
    let mut found = pairs.iter().filter(|pair| is_services(&pair.key));
    let Some(services) = found.next() else {
        return refused(1, "A Compose file has \"services\": none was found");
    };
    if let Some(twice) = found.next() {
        let (what, line) = ("\"services\" twice", twice.line);
        return Err(Unread { what, line }.into());
    }
    services_of(&services.value)
}

fn services_of(node: &Node) -> Read<Vec<Service>> {
    let Some(pairs) = &node.pairs else {
        return refused(node.line, "\"services\" is a map of services");
    };
    let mut services: Vec<Service> = Vec::new();
    for pair in pairs {
        let line = pair.line;
        let name = if pair.merge {
            String::new()
        } else {
            as_text(Some(&pair.key), line)?
        };
        if name.is_empty() {
            return refused(line, "A service has no name");
        }
        if services.iter().any(|service| service.name == name) {
            return refused(line, format!("The service {name} is there twice"));
        }
        // By its name among them all: one that is there twice is the last of its name.
        let service = match node.value.get(&name) {
            Some(service @ (Yaml::Null | Yaml::Map(_))) => service,
            _ => return refused(pair.value.line, format!("The service {name} is no map")),
        };
        services.push(service_of(name, service, line)?);
    }
    for service in &services {
        let known = |other: &&String| !services.iter().any(|one| one.name == **other);
        if let Some(unknown) = service.depends_on.iter().find(known) {
            let words = format!(
                "The service {} depends on {unknown}, which the file does not have",
                service.name
            );
            return refused(service.line, words);
        }
    }
    Ok(services)
}

fn service_of(name: String, service: &Yaml, line: usize) -> Read<Service> {
    let image = as_text(service.get("image"), line)?;
    let build = match service.get("build") {
        Some(build @ (Yaml::Map(_) | Yaml::List(_))) => {
            let context = as_text(build.get("context"), line)?;
            if context.is_empty() {
                ".".into()
            } else {
                context
            }
        }
        build => as_text(build, line)?,
    };
    let technology = if !image.is_empty() {
        Some(image_technology(&image))
    } else {
        (!build.is_empty()).then(|| format!("build: {build}"))
    };
    let mut description = None;
    for key in DESCRIPTION_LABELS {
        if description.is_none() {
            description = label(service.get("labels"), key, line)?;
        }
    }
    let mut depends_on = Vec::new();
    match service.get("depends_on") {
        Some(Yaml::List(items)) => {
            for item in items {
                depends_on.push(as_text(Some(item), line)?);
            }
        }
        Some(map) => depends_on.extend(map.own_keys().into_iter().map(str::to_string)),
        None => {}
    }
    if let Some(Yaml::List(links)) = service.get("links") {
        for link in links {
            let link = as_text(Some(link), line)?;
            depends_on.push(link.split(':').next().unwrap_or("").to_string());
        }
    }
    // The reference leaves out the service itself and what is named twice, which nothing here shows:
    // of these only one that the file does not have is ever said.
    depends_on.retain(|other| !other.is_empty());
    Ok(Service {
        name,
        technology: technology.filter(|said| !said.is_empty()),
        description,
        depends_on,
        line,
    })
}

/// `looseName`: a name as a file and a model may both write it, its letters and digits alone.
fn loose_name(name: &str) -> String {
    js::lower(name)
        .chars()
        .filter(|c| crate::js::is_letter_or_number(*c))
        .collect()
}

/// `sameTechnology`: whether the technology a model gives a container is what the file says.
fn same_technology(model: Option<&str>, file: Option<&str>) -> bool {
    let (model, file) = (model.unwrap_or(""), file.unwrap_or(""));
    if file.starts_with("build: ") && !js::trim(model).starts_with("build: ") {
        return true;
    }
    js::lower(js::trim(model)) == js::lower(js::trim(file))
}

/// `composeDrift`: what differs between a Compose file and the containers of a box.
pub(crate) fn compose_drift(ws: &Workspace, box_id: &str, text: &str) -> Read<Vec<Value>> {
    let services = read_compose(text)?;
    let inside = |o: &&ModelObject| o.parent.as_deref() == Some(box_id) && o.kind == "container";
    let containers: Vec<&ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| &**o)
        .filter(inside)
        .collect();
    let mut entries = Vec::new();
    let said = |text: Option<&str>| text.filter(|text| !text.is_empty()).map(|text| json!(text));
    let entry = |pairs: Vec<(&str, Option<Value>)>| {
        let pairs = pairs.into_iter();
        let pairs = pairs.filter_map(|(key, value)| Some((key.to_string(), value?)));
        Value::Object(pairs.collect())
    };
    for service in &services {
        let name = loose_name(&service.name);
        let technology = service.technology.as_deref();
        let found = containers.iter().find(|one| loose_name(&one.name) == name);
        let Some(found) = found else {
            entries.push(entry(vec![
                ("kind", Some(json!("missing"))),
                ("service", Some(json!(service.name))),
                ("technology", said(technology)),
                ("description", said(service.description.as_deref())),
            ]));
            continue;
        };
        if !same_technology(found.technology.as_deref(), technology) {
            entries.push(entry(vec![
                ("kind", Some(json!("differing"))),
                ("box", Some(json!(found.id))),
                ("name", Some(json!(found.name))),
                ("model", said(found.technology.as_deref())),
                ("file", said(technology)),
            ]));
        }
    }
    for container in containers {
        let technology = container.technology.as_deref().unwrap_or("");
        let name = loose_name(&container.name);
        if looks_like_image(technology) && !services.iter().any(|s| loose_name(&s.name) == name) {
            entries.push(json!({
                "kind": "extra",
                "box": container.id,
                "name": container.name,
                "technology": technology,
            }));
        }
    }
    Ok(entries)
}
