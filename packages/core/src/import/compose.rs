//! A Docker Compose file as a container diagram (`diagram/compose.ts`): its services in a software
//! system named after the project, `depends_on` and `links` as relationships. The YAML is read by
//! `yaml/`, as the package the web app has reads it. (`crate::compose` compares such a file with
//! the containers of a box, with a reader of its own that takes part of YAML.)

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use super::pattern::{give_up, pattern};
use super::yaml::{self, Js, NodeId, Scalar, Values, What, Yaml};
use super::{Fields, Stop, Taken, id_from};
use crate::compose::image_technology;
use crate::js::{number_string, trim};
use crate::uml_data::array_index;

struct Service {
    name: String,
    technology: Option<String>,
    description: Option<String>,
    depends_on: Vec<String>,
    line: usize,
}

const DESCRIPTIONS: [&str; 2] = [
    "org.opencontainers.image.description",
    "com.drillgram.description",
];

/// `asText`: a text or a number, trimmed; anything else is empty.
fn as_text(value: Option<&Js>) -> String {
    match value {
        Some(Js::Text(text)) => trim(text).to_owned(),
        Some(Js::Number(n)) => number_string(*n),
        _ => String::new(),
    }
}

fn filled(text: String) -> Option<String> {
    (!text.is_empty()).then_some(text)
}

/// `label`: of a map, or of a list of `key=value`, where the first with the name counts.
fn label(values: &Values, labels: &Js, key: &str) -> Option<String> {
    if let Some(items) = values.list(labels) {
        return items.iter().find_map(|item| {
            let item = as_text(Some(item));
            let (name, value) = item.split_once('=').unwrap_or((&item, ""));
            (name == key).then(|| trim(value).to_owned())
        });
    }
    values
        .object(labels)
        .map(|labels| as_text(labels.get(key)))
        .filter(|text| !text.is_empty())
}

/// `doc.contents.get(key)`: the value of the first pair whose key says so.
fn get(yaml: &Yaml, items: &[(NodeId, Option<NodeId>)], key: &str) -> Option<NodeId> {
    items.iter().find_map(|(name, value)| {
        let is = matches!(&yaml.nodes[*name].what, What::Scalar { value: Scalar::Text(text), .. } if text == key);
        is.then_some(*value)
    })?
}

/// What a scalar node says, as `asText` has it.
fn node_text(yaml: &Yaml, node: NodeId) -> String {
    match &yaml.nodes[node].what {
        What::Scalar {
            value: Scalar::Text(text),
            ..
        } => trim(text).to_owned(),
        What::Scalar {
            value: Scalar::Number(n),
            ..
        } => number_string(*n),
        _ => String::new(),
    }
}

/// `all.services[name]`: none for `undefined`, and for what is neither an object nor null.
fn service_of(values: &Values, services: &Js, name: &str) -> Option<Js> {
    if let Some(items) = values.list(services) {
        return items.get(array_index(name)? as usize).cloned();
    }
    let found = values.object(services).and_then(|all| all.get(name));
    // Every object has a prototype, which reads as a service that says nothing.
    found
        .cloned()
        .or_else(|| (name == "__proto__").then_some(Js::Null))
}

fn service(values: &Values, name: &str, line: usize, value: &Js) -> Service {
    let nothing = indexmap::IndexMap::new();
    let said = values.object(value).unwrap_or(&nothing);
    let image = as_text(said.get("image"));
    let build = match said.get("build") {
        Some(Js::List(_)) => ".".to_owned(),
        Some(build) => values.object(build).map_or_else(
            || as_text(Some(build)),
            |build| filled(as_text(build.get("context"))).unwrap_or_else(|| ".".to_owned()),
        ),
        None => String::new(),
    };
    let technology = if !image.is_empty() {
        Some(image_technology(&image))
    } else {
        filled(build).map(|build| format!("build: {build}"))
    };
    let description = said.get("labels").and_then(|labels| {
        DESCRIPTIONS
            .iter()
            .find_map(|key| label(values, labels, key).and_then(filled))
    });
    let mut depends: Vec<String> = match said.get("depends_on") {
        Some(depends) => match (values.list(depends), values.object(depends)) {
            (Some(items), _) => items.iter().map(|item| as_text(Some(item))).collect(),
            (_, Some(items)) => {
                // `Object.keys`: numbers first, in their order.
                let mut keys: Vec<&String> = items.keys().collect();
                keys.sort_by_key(|key| array_index(key).map_or(u64::MAX, u64::from));
                keys.into_iter().cloned().collect()
            }
            _ => Vec::new(),
        },
        None => Vec::new(),
    };
    if let Some(links) = said.get("links").and_then(|links| values.list(links)) {
        depends.extend(links.iter().map(|link| {
            let link = as_text(Some(link));
            link.split(':').next().unwrap_or("").to_owned()
        }));
    }
    let mut seen = HashSet::new();
    depends.retain(|other| !other.is_empty() && other != name && seen.insert(other.clone()));
    Service {
        name: name.to_owned(),
        technology: technology.and_then(filled),
        description,
        depends_on: depends,
        line,
    }
}

/// `readCompose`: the project's name and the services.
fn file(text: &str) -> Result<(Option<String>, Vec<Service>), Stop> {
    let yaml = yaml::read(text).map_err(|wrong| {
        let first = wrong.words.split('\n').next().unwrap_or("");
        let words = pattern!(r" at line \d+, column \d+:?$").replace_all(first, |_| String::new());
        Stop::at(words, wrong.line)
    })?;
    let Some(What::Map(items)) = yaml.contents.map(|top| &yaml.nodes[top].what) else {
        return Err(Stop::at(
            "A Compose file is a map with \"services\"",
            yaml.contents.map_or(1, |top| yaml.line(top)),
        ));
    };
    let project = get(&yaml, items, "name")
        .map(|name| node_text(&yaml, name))
        .and_then(filled);
    let Some(services) = get(&yaml, items, "services") else {
        return Err(Stop::at(
            "A Compose file has \"services\": none was found",
            1,
        ));
    };
    let What::Map(named) = &yaml.nodes[services].what else {
        return Err(Stop::at(
            "\"services\" is a map of services",
            yaml.line(services),
        ));
    };
    let (all, values) = yaml.value().map_err(Stop::whole)?;
    let all = values
        .object(&all)
        .and_then(|all| all.get("services"))
        .cloned()
        .unwrap_or(Js::Null);
    if all == Js::Null && !named.is_empty() {
        give_up("services that are null, which JavaScript refuses in its own words");
    }
    let mut found: Vec<Service> = Vec::with_capacity(named.len());
    let mut names = HashSet::new();
    for (key, value) in named {
        let line = yaml.line(*key);
        let name = node_text(&yaml, *key);
        if name.is_empty() {
            return Err(Stop::at("A service has no name", line));
        }
        if !names.insert(name.clone()) {
            return Err(Stop::at(format!("The service {name} is there twice"), line));
        }
        match service_of(&values, &all, &name) {
            Some(said @ (Js::Null | Js::Object(_))) => {
                found.push(service(&values, &name, line, &said));
            }
            _ => {
                let line = value.map_or(line, |value| yaml.line(value));
                return Err(Stop::at(format!("The service {name} is no map"), line));
            }
        }
    }
    for service in &found {
        if let Some(unknown) = service.depends_on.iter().find(|one| !names.contains(*one)) {
            return Err(Stop::at(
                format!(
                    "The service {} depends on {unknown}, which the file does not have",
                    service.name
                ),
                service.line,
            ));
        }
    }
    Ok((project, found))
}

/// `composeDiagram`.
pub(super) fn read(text: &str) -> Result<Value, Stop> {
    let (project, services) = file(text)?;
    let mut taken = Taken::default();
    let ids: HashMap<&str, String> = services
        .iter()
        .map(|service| {
            let id = taken.free(&id_from(&service.name, "s_"), "_");
            (service.name.as_str(), id)
        })
        .collect();
    let stores = pattern!(
        r"(^|\/)(postgres|postgis|mysql|mariadb|mongo|mongodb|redis|valkey|memcached|cassandra|elasticsearch|opensearch|clickhouse|cockroach|couchdb|influxdb|neo4j|minio|etcd)([-/]|$)"
    );
    let elements: Vec<Value> = services
        .iter()
        .map(|service| {
            let is_store = service.technology.as_deref().is_some_and(|technology| {
                !technology.starts_with("build: ")
                    && stores.test(technology.split(':').next().unwrap_or(""))
            });
            Fields::default()
                .set("id", ids[service.name.as_str()].as_str())
                .set("kind", "container")
                .set("name", service.name.as_str())
                .maybe("technology", service.technology.as_deref())
                .maybe("description", service.description.as_deref())
                .maybe("shape", is_store.then_some("cylinder"))
                .done()
        })
        .collect();
    let relationships: Vec<Value> = services
        .iter()
        .flat_map(|service| service.depends_on.iter().map(move |other| (service, other)))
        .map(|(service, other)| {
            json!({ "from": ids[service.name.as_str()], "to": ids[other.as_str()], "label": "Depends on" })
        })
        .collect();
    let members: Vec<&str> = services
        .iter()
        .map(|service| ids[service.name.as_str()].as_str())
        .collect();
    let boundary = json!({
        "id": taken.free("compose_project", "_"),
        "kind": "softwareSystem",
        "name": project.as_deref().unwrap_or("Docker Compose"),
        "members": members,
    });
    Ok(json!({
        "level": "container",
        "elements": elements,
        "relationships": relationships,
        "boundary": boundary,
    }))
}
