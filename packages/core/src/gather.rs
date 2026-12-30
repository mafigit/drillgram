//! `workspacesGathered` (J99), as `gatherSources` in `packages/model/src/diagram/gather.ts` makes
//! it: people and software systems of other workspaces come onto the Overview as linked boxes,
//! each remembering its sources. The event carries what the sources said at that moment, as
//! `landscapeOf` there takes it from a source workspace ([`landscape_of`]).

use std::borrow::Cow;

use serde::Serialize;
use serde_json::Value;

use crate::boxes::{remove_connections, remove_objects, sync_view};
use crate::event::{Applied, truthy};
use crate::js::{collapse_spaces, is_space, lower, trim};
use crate::model::{Connection, ModelObject, ROOT_VIEW_ID, SourceLink, Workspace};
use crate::quick::{HashMap, HashSet};
use crate::shared::Shared;

const GATHERED_KINDS: [&str; 2] = ["person", "softwareSystem"];

/// A gathered box as the event carries it: read from one, once `isGatheredSource` let it through,
/// or to be written into one.
#[derive(Serialize)]
struct GatheredBox<'v> {
    id: &'v str,
    kind: &'v str,
    name: &'v str,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'v str>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    external: bool,
}

#[derive(Serialize)]
struct Relationship<'v> {
    from: &'v str,
    to: &'v str,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<&'v str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    technology: Option<&'v str>,
}

/// What a source workspace says at the moment it is gathered.
#[derive(Serialize)]
pub struct Source<'v> {
    workspace: &'v str,
    name: &'v str,
    boxes: Vec<GatheredBox<'v>>,
    relationships: Vec<Relationship<'v>>,
}

/// `typeof v === 'string' && v.trim() !== ''`.
fn text(value: Option<&Value>) -> Option<&str> {
    value
        .and_then(Value::as_str)
        .filter(|s| !trim(s).is_empty())
}

/// `v === undefined || typeof v === 'string'`: `Some(None)` for none, `None` for refused.
fn optional(value: Option<&Value>) -> Option<Option<&str>> {
    match value {
        None => Some(None),
        Some(Value::String(s)) => Some(Some(s)),
        Some(_) => None,
    }
}

/// `isGatheredSource`: a log may hold anything.
fn source(value: &Value) -> Option<Source<'_>> {
    let source = value.as_object()?;
    let workspace = text(source.get("workspace"))?;
    let name = text(source.get("name"))?;
    let boxes = source
        .get("boxes")?
        .as_array()?
        .iter()
        .map(|b| {
            let b = b.as_object()?;
            let kind = b.get("kind").and_then(Value::as_str)?;
            Some(GatheredBox {
                id: text(b.get("id"))?,
                name: text(b.get("name"))?,
                kind: GATHERED_KINDS.contains(&kind).then_some(kind)?,
                description: optional(b.get("description"))?,
                external: truthy(b.get("external")),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let relationships = source
        .get("relationships")?
        .as_array()?
        .iter()
        .map(|r| {
            let r = r.as_object()?;
            Some(Relationship {
                from: text(r.get("from"))?,
                to: text(r.get("to"))?,
                label: optional(r.get("label"))?,
                technology: optional(r.get("technology"))?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    Some(Source {
        workspace,
        name,
        boxes,
        relationships,
    })
}

/// A name as people read it: case and spaces do not count.
fn read_as(name: &str) -> String {
    lower(&collapse_spaces(trim(name)))
}

/// `uniqueId`: the name's letters and digits, numbered on when taken.
pub(crate) fn unique_id(name: &str, taken: &mut HashSet<String>) -> String {
    let mut base: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect();
    if base.is_empty() {
        base = "element".to_string();
    }
    if base.starts_with(|c: char| c.is_ascii_digit()) {
        base = format!("_{base}");
    }
    let mut id = base.clone();
    let mut n = 2;
    while taken.contains(&id) || id == "__proto__" {
        id = format!("{base}{n}");
        n += 1;
    }
    taken.insert(id.clone());
    id
}

/// `s?.trim() || undefined`.
fn trimmed(value: Option<&str>) -> Option<String> {
    value
        .map(|s| s.trim_matches(is_space))
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn has_link(sources: &Option<Vec<SourceLink>>, test: impl Fn(&SourceLink) -> bool) -> bool {
    sources.as_ref().is_some_and(|links| links.iter().any(test))
}

/// `gatherSources`: the workspace with what its sources say now.
pub fn gather_sources<'a>(ws: &'a Workspace, sources: &[Value]) -> Applied<Cow<'a, Workspace>> {
    let Some(sources) = sources.iter().map(source).collect::<Option<Vec<_>>>() else {
        return Ok(Cow::Borrowed(ws));
    };
    let mut objects = ws.model.objects.clone();
    let mut connections = ws.model.connections.clone();
    let mut taken: HashSet<String> = objects.iter().map(|o| o.id.clone()).collect();
    // Each box's name as people read it, kept beside the boxes: every gathered box is looked for by it.
    let mut names: Vec<String> = objects.iter().map(|o| read_as(&o.name)).collect();
    let mut used: HashSet<String> = connections.iter().map(|c| c.id.clone()).collect();
    let mut lost_objects: Vec<String> = Vec::new();
    let mut lost_connections: Vec<String> = Vec::new();

    for source in &sources {
        let of = |link: &SourceLink| link.workspace == source.workspace;
        // The box of this workspace for each box of the source, by its id there: an index.
        let mut target: HashMap<&str, usize> = HashMap::default();
        let mut matched: HashSet<usize> = HashSet::default();
        for b in &source.boxes {
            let name = read_as(b.name);
            let linked = (0..objects.len()).find(|&i| {
                !matched.contains(&i) && has_link(&objects[i].sources, |l| of(l) && l.id == b.id)
            });
            let named = linked.or_else(|| {
                (0..objects.len()).find(|&i| {
                    let o = &objects[i];
                    !matched.contains(&i)
                        && o.parent.is_none()
                        && o.kind == b.kind
                        && names[i] == name
                        && !has_link(&o.sources, of)
                })
            });
            let at = named.unwrap_or_else(|| {
                objects.push(Shared::from(ModelObject {
                    id: unique_id(b.name, &mut taken),
                    kind: b.kind.to_string(),
                    name: trim(b.name).to_string(),
                    ..ModelObject::default()
                }));
                names.push(name.clone());
                objects.len() - 1
            });
            matched.insert(at);
            target.insert(b.id, at);
            let object = &mut objects[at];
            let others: Vec<SourceLink> = object
                .sources
                .iter()
                .flatten()
                .filter(|l| !of(l))
                .cloned()
                .collect();
            // An owner's word beats a mere mention; among equals, this one is the latest.
            let says = !b.external || others.iter().all(|l| l.external == Some(true));
            let mut links = others;
            links.push(SourceLink {
                workspace: source.workspace.to_string(),
                workspace_name: source.name.to_string(),
                id: b.id.to_string(),
                external: b.external.then_some(true),
            });
            object.sources = Some(links);
            if says {
                object.name = trim(b.name).to_string();
                names[at] = name;
                object.description = trimmed(b.description);
            }
        }
        // What this source no longer has.
        for (i, object) in objects.iter_mut().enumerate() {
            if !has_link(&object.sources, of) || matched.contains(&i) {
                continue;
            }
            let links = object.sources.as_mut().expect("it has a link");
            links.retain(|l| !of(l));
            if links.is_empty() {
                object.sources = None;
                lost_objects.push(object.id.clone());
            }
        }

        let mut kept: HashSet<usize> = HashSet::default();
        for r in &source.relationships {
            let (Some(&from), Some(&to)) = (target.get(r.from), target.get(r.to)) else {
                continue;
            };
            if from == to {
                continue;
            }
            let (from, to) = (objects[from].id.clone(), objects[to].id.clone());
            let id = format!("{}>{}", r.from, r.to);
            let label = trimmed(r.label);
            let technology = trimmed(r.technology);
            let found = (0..connections.len())
                .find(|&i| {
                    !kept.contains(&i) && has_link(&connections[i].sources, |l| of(l) && l.id == id)
                })
                .or_else(|| {
                    (0..connections.len()).find(|&i| {
                        let c = &connections[i];
                        !kept.contains(&i)
                            && c.from == from
                            && c.to == to
                            && read_as(c.label.as_deref().unwrap_or(""))
                                == read_as(label.as_deref().unwrap_or(""))
                            && !has_link(&c.sources, of)
                    })
                });
            let at = found.unwrap_or_else(|| {
                let mut next = connections.len() + 1;
                while used.contains(&format!("c{next}")) {
                    next += 1;
                }
                let id = format!("c{next}");
                used.insert(id.clone());
                connections.push(Shared::from(Connection {
                    id,
                    from: from.clone(),
                    to: to.clone(),
                    ..Connection::default()
                }));
                connections.len() - 1
            });
            kept.insert(at);
            let connection = &mut connections[at];
            connection.from = from;
            connection.to = to;
            connection.label = label;
            connection.technology = technology;
            let mut links: Vec<SourceLink> = connection
                .sources
                .iter()
                .flatten()
                .filter(|l| !of(l))
                .cloned()
                .collect();
            links.push(SourceLink {
                workspace: source.workspace.to_string(),
                workspace_name: source.name.to_string(),
                id,
                external: None,
            });
            connection.sources = Some(links);
        }
        for (i, connection) in connections.iter_mut().enumerate() {
            if !has_link(&connection.sources, of) || kept.contains(&i) {
                continue;
            }
            let links = connection.sources.as_mut().expect("it has a link");
            links.retain(|l| !of(l));
            if links.is_empty() {
                connection.sources = None;
                lost_connections.push(connection.id.clone());
            }
        }
    }
    for object in &mut objects {
        let Some(links) = &object.sources else {
            continue;
        };
        // A box that came back (another source still has it) is no loss.
        lost_objects.retain(|id| *id != object.id);
        // External when every source holds it so, also after its owner let it go.
        object.external = links
            .iter()
            .all(|l| l.external == Some(true))
            .then_some(true);
    }
    for connection in &connections {
        if connection.sources.is_some() {
            lost_connections.retain(|id| *id != connection.id);
        }
    }
    if objects == ws.model.objects && connections == ws.model.connections {
        return Ok(Cow::Borrowed(ws));
    }

    let mut gathered = ws.clone();
    gathered.model.objects = objects;
    gathered.model.connections = connections;
    let gathered = remove_connections(&gathered, &lost_connections).into_owned();
    let gathered = remove_objects(&gathered, &lost_objects).into_owned();
    Ok(Cow::Owned(sync_view(&gathered, ROOT_VIEW_ID)?.into_owned()))
}

/// `landscapeOf`: what a workspace gives a landscape. The people and software systems that stand in
/// no other box, and one relationship per pair of them and direction for what connects them or
/// their parts: what the first direct one says, else the first.
pub fn landscape_of<'w>(ws: &'w Workspace, workspace: &'w str, name: &'w str) -> Source<'w> {
    let by_id: HashMap<&str, &ModelObject> = (ws.model.objects.iter())
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    // The box a box stands in at the end; none for one that is not there.
    let outermost = |id: &str| {
        let mut at = *by_id.get(id)?;
        let mut seen = HashSet::default();
        while let Some(parent) = &at.parent
            && seen.insert(at.id.as_str())
        {
            at = by_id.get(parent.as_str())?;
        }
        Some(at.id.as_str())
    };
    let boxes: Vec<GatheredBox> = (ws.model.objects.iter())
        .filter(|o| o.parent.is_none() && GATHERED_KINDS.contains(&o.kind.as_str()))
        .map(|o| GatheredBox {
            id: &o.id,
            kind: &o.kind,
            name: &o.name,
            description: o.description.as_deref(),
            external: o.external == Some(true),
        })
        .collect();
    let gathered: HashSet<&str> = boxes.iter().map(|b| b.id).collect();
    let mut relationships: Vec<Relationship> = Vec::new();
    // Where the one of a pair is, by what a landscape links it by, and which are direct ones.
    let mut places: HashMap<String, usize> = HashMap::default();
    let mut direct: Vec<bool> = Vec::new();
    for c in &ws.model.connections {
        let (Some(from), Some(to)) = (outermost(&c.from), outermost(&c.to)) else {
            continue;
        };
        if from == to || !gathered.contains(from) || !gathered.contains(to) {
            continue;
        }
        let at = *(places.entry(format!("{from}>{to}"))).or_insert(relationships.len());
        let is_direct = c.from == from && c.to == to;
        let said = Relationship {
            from,
            to,
            label: c.label.as_deref(),
            technology: c.technology.as_deref(),
        };
        if at == relationships.len() {
            relationships.push(said);
            direct.push(is_direct);
        } else if is_direct && !direct[at] {
            relationships[at] = said;
            direct[at] = true;
        }
    }
    Source {
        workspace,
        name,
        boxes,
        relationships,
    }
}

/// `gatheredChanges`: what gathering changed, in words for the change log: ": 2 added, 1 changed,
/// 1 deleted", nothing where it changed no box.
pub(crate) fn gathered_changes(before: &Workspace, after: &Workspace) -> String {
    fn by_id(ws: &Workspace) -> HashMap<&str, &ModelObject> {
        ws.model
            .objects
            .iter()
            .map(|o| (o.id.as_str(), &**o))
            .collect()
    }
    let (was, now) = (by_id(before), by_id(after));
    let added = now.keys().filter(|id| !was.contains_key(*id)).count();
    let deleted = was.keys().filter(|id| !now.contains_key(*id)).count();
    let changed = now
        .values()
        .filter(|o| {
            was.get(o.id.as_str()).is_some_and(|old| {
                old.name != o.name || old.description != o.description || old.external != o.external
            })
        })
        .count();
    let parts: Vec<String> = [(added, "added"), (changed, "changed"), (deleted, "deleted")]
        .iter()
        .filter(|(count, _)| *count > 0)
        .map(|(count, what)| format!("{count} {what}"))
        .collect();
    if parts.is_empty() {
        String::new()
    } else {
        format!(": {}", parts.join(", "))
    }
}
