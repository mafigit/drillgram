//! Containers from a Docker Compose file (J100), and what differs between the file and the model:
//! `packages/model/src/diagram/compose.ts`, read only. The file is read as the import reads it
//! (`compose.rs`).

use serde_json::{Value, json};

use super::{NotRead, compose_services};
use crate::js;
use crate::model::{ModelObject, Workspace};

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
pub(crate) fn compose_drift(
    ws: &Workspace,
    box_id: &str,
    text: &str,
) -> Result<Vec<Value>, NotRead> {
    let services = compose_services(text)?;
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
