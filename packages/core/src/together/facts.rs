//! What a workspace says, as facts about things known by what made them, not by their ids:
//! `together/facts.ts` of the model, which says why.

use std::cell::OnceCell;
use std::rc::Rc;
use std::sync::Arc;

use serde_json::{Map, Value, json};

use crate::js;
use crate::model::{FlowStep, ROOT_VIEW_ID, View, ViewGroup, Workspace};
use crate::quick::{HashMap, HashSet, IndexMap};
use crate::weight::number_text;

/// What an id can be of (`ThingKind`), by its name.
pub type Kind = &'static str;

/// A thing where it is: `within` the view or the interaction its id counts in.
#[derive(Clone, Debug)]
pub struct Here {
    pub kind: Kind,
    pub id: String,
    pub within: String,
}

/// The origins of the things of a workspace, by [`key_of`].
pub type Origins = IndexMap<String, String>;

pub fn key_of(kind: &str, id: &str, within: &str) -> String {
    format!("{kind}\n{within}\n{id}")
}

fn nowhere(id: &str) -> String {
    format!("nothing\n{id}")
}

/// The box a view named by it is inside of; none for any other view.
pub fn inside_of(view: &str) -> Option<&str> {
    view.strip_prefix("inside-")
}

/// The state of one side at one moment.
pub struct Shot {
    pub ws: Arc<Workspace>,
    pub threads: Rc<Vec<Value>>,
    pub origins: Rc<Origins>,
    json: OnceCell<Value>,
    facts: OnceCell<Facts>,
    ids: OnceCell<HashMap<String, String>>,
}

/// One thing a workspace says: of what, which field of it, and what.
pub struct Fact {
    pub about: Here,
    pub field: String,
    /// What it says, with the origins of the things it names: what is compared.
    pub value: String,
    /// The same as the workspace has it.
    pub raw: Option<Value>,
    /// Of a card: the view it is on.
    pub view: Option<String>,
    /// The origins of the things it is about and names.
    pub names: Vec<String>,
}

#[derive(Default)]
pub struct Facts {
    pub all: IndexMap<String, Rc<Fact>>,
    /// The things of each list, by origin, in their order.
    pub orders: IndexMap<String, Vec<String>>,
}

impl Shot {
    pub fn new(ws: Arc<Workspace>, threads: Rc<Vec<Value>>, origins: Rc<Origins>) -> Shot {
        Shot {
            ws,
            threads,
            origins,
            json: OnceCell::new(),
            facts: OnceCell::new(),
            ids: OnceCell::new(),
        }
    }

    /// The workspace as JSON, which the facts are read from: made for a state that is looked at, not
    /// for each one a log goes through.
    pub fn json(&self) -> &Value {
        self.json
            .get_or_init(|| serde_json::to_value(&*self.ws).expect("a workspace is JSON"))
    }

    /// `factsOf`.
    pub fn facts(&self) -> &Facts {
        self.facts.get_or_init(|| Reading::of(self))
    }

    /// The id of a thing by its kind and origin (`idIn`).
    pub fn id_of(&self, kind: &str, origin: &str) -> Option<&str> {
        let ids = self.ids.get_or_init(|| {
            let mut found = HashMap::default();
            for (key, origin) in self.origins.iter() {
                let mut parts = key.split('\n');
                let kind = parts.next().unwrap_or_default();
                let id = parts.nth(1).unwrap_or_default();
                found.insert(format!("{kind}\n{origin}"), id.to_string());
            }
            found
        });
        ids.get(&format!("{kind}\n{origin}")).map(String::as_str)
    }
}

/// A value as text, whatever the order its fields were set in and however its numbers are written.
pub fn canonical(value: &Value) -> String {
    match value {
        Value::Array(all) => format!(
            "[{}]",
            all.iter().map(canonical).collect::<Vec<_>>().join(",")
        ),
        Value::Object(fields) => {
            let each = sorted(fields)
                .into_iter()
                .map(|(key, one)| format!("{}:{}", Value::from(key), canonical(one)));
            format!("{{{}}}", each.collect::<Vec<_>>().join(","))
        }
        Value::Number(number) => number_text(number),
        other => other.to_string(),
    }
}

fn sorted(fields: &Map<String, Value>) -> Vec<(&str, &Value)> {
    let mut all: Vec<(&str, &Value)> = fields
        .iter()
        .map(|(key, one)| (key.as_str(), one))
        .collect();
    all.sort_by(|a, b| js::utf16_cmp(a.0, b.0));
    all
}

pub fn list<'a>(value: &'a Value, field: &str) -> &'a [Value] {
    value
        .get(field)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}
pub fn text<'a>(value: &'a Value, field: &str) -> Option<&'a str> {
    value.get(field).and_then(Value::as_str)
}
fn deep<'a>(value: &'a Value, path: &[&str]) -> Option<&'a Value> {
    path.iter().try_fold(value, |value, step| value.get(step))
}
fn record<'a>(value: &'a Value, field: &str) -> impl Iterator<Item = (&'a String, &'a Value)> {
    value
        .get(field)
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
}
/// A decision's number as the id it is.
fn number(value: &Value, field: &str) -> Option<String> {
    value
        .get(field)
        .and_then(Value::as_f64)
        .map(js::number_string)
}
fn id_of(value: &Value) -> String {
    text(value, "id").unwrap_or_default().to_string()
}

/// A message or a fragment, and the fragment around it with which of its operands.
struct Placed<'a> {
    fragment: &'a Value,
    around: Option<(&'a str, usize)>,
}

/// `fragmentsOf`: those of an interaction in their order.
fn fragments_of(interaction: &Value) -> Vec<Placed<'_>> {
    fn walk<'a>(
        fragments: &'a [Value],
        around: Option<(&'a str, usize)>,
        into: &mut Vec<Placed<'a>>,
    ) {
        for fragment in fragments {
            into.push(Placed { fragment, around });
            for (at, operand) in list(fragment, "operands").iter().enumerate() {
                let id = text(fragment, "id").unwrap_or_default();
                walk(list(operand, "fragments"), Some((id, at)), into);
            }
        }
    }
    let mut all = Vec::new();
    walk(list(interaction, "fragments"), None, &mut all);
    all
}
fn kind_of_fragment(fragment: &Value) -> Kind {
    if fragment.get("operands").is_some() {
        "fragment"
    } else {
        "message"
    }
}

/// `thingsOf`: every thing of a workspace, a thing before what is named by it.
fn things_of(ws: &Workspace, threads: &[Value]) -> Vec<Here> {
    let mut all = Vec::new();
    let mut put = |kind: Kind, id: &str, within: &str| {
        all.push(Here {
            kind,
            id: id.to_string(),
            within: within.to_string(),
        });
    };
    for object in &ws.model.objects {
        put("object", &object.id, "");
    }
    for connection in &ws.model.connections {
        put("connection", &connection.id, "");
    }
    for view in &ws.views {
        put("view", &view.id, "");
        for frame in view.groups.iter().flatten() {
            put("frame", &frame.id, &view.id);
        }
        for step in view.flow.iter().flat_map(|flow| &flow.steps) {
            put("step", &step.id, &view.id);
        }
    }
    for group in ws.tags.iter().flatten() {
        put("tagGroup", &group.id, "");
        for tag in &group.tags {
            put("tag", &tag.id, "");
        }
    }
    for decision in ws.decisions.iter().flatten() {
        put("decision", &js::number_string(decision.number), "");
    }
    for (id, interaction) in ws.interactions.iter().flatten() {
        put("interaction", id, "");
        for Placed { fragment, .. } in fragments_of(interaction) {
            put(kind_of_fragment(fragment), &id_of(fragment), id);
        }
        for change in list(interaction, "stateChanges") {
            put("stateChange", &id_of(change), id);
        }
        for constraint in list(interaction, "timeConstraints") {
            put("timeConstraint", &id_of(constraint), id);
        }
    }
    for source in ws.sysml_sources.iter().flatten() {
        put("source", &id_of(source), "");
    }
    for set in ws.icon_sets.iter().flatten() {
        put("iconSet", &set.prefix, "");
    }
    for thread in threads {
        put("thread", &id_of(thread), "");
    }
    crate::work::did(all.len());
    all
}

/// Whether two workspaces have the same things in the same order: then each has the origins of the
/// other. Most changes make nothing and take nothing away, and what they left alone is shared.
pub fn same_things(a: &Workspace, b: &Workspace) -> bool {
    fn alike<T>(a: &[T], b: &[T], same: impl Fn(&T, &T) -> bool) -> bool {
        a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
    }
    fn either<T>(a: &Option<Vec<T>>, b: &Option<Vec<T>>, same: impl Fn(&T, &T) -> bool) -> bool {
        alike(
            a.as_deref().unwrap_or_default(),
            b.as_deref().unwrap_or_default(),
            same,
        )
    }
    fn frames(view: &View) -> &[ViewGroup] {
        view.groups.as_ref().map_or(&[], |groups| groups)
    }
    fn steps(view: &View) -> &[FlowStep] {
        view.flow.as_ref().map_or(&[], |flow| &flow.steps)
    }
    let (one, other) = (&a.model, &b.model);
    (one.objects.same(&other.objects)
        || alike(&one.objects, &other.objects, |a, b| {
            a.same(b) || a.id == b.id
        }))
        && (one.connections.same(&other.connections)
            || alike(&one.connections, &other.connections, |a, b| {
                a.same(b) || a.id == b.id
            }))
        && alike(&a.views, &b.views, |a, b| {
            a.same(b)
                || (a.id == b.id
                    && alike(frames(a), frames(b), |a, b| a.id == b.id)
                    && alike(steps(a), steps(b), |a, b| a.id == b.id))
        })
        && either(&a.tags, &b.tags, |a, b| {
            a.id == b.id && alike(&a.tags, &b.tags, |a, b| a.id == b.id)
        })
        && either(&a.decisions, &b.decisions, |a, b| a.number == b.number)
        && a.interactions == b.interactions
        && either(&a.sysml_sources, &b.sysml_sources, |a, b| {
            id_of(a) == id_of(b)
        })
        && either(&a.icon_sets, &b.icon_sets, |a, b| a.prefix == b.prefix)
}

fn folded(name: &str) -> String {
    js::trim(name).to_lowercase()
}

/// A box or a line a usage has of its definition: `<usage>__<member>` (sysml/inherited.ts).
struct Copied {
    kind: Kind,
    usage: String,
    member: String,
}

struct Made<'a> {
    maker: &'a str,
    after: Origins,
    counts: HashMap<Kind, usize>,
    copies: IndexMap<String, Copied>,
}

impl Made<'_> {
    fn make(&mut self, kind: Kind) -> String {
        let nth = self.counts.entry(kind).or_default();
        *nth += 1;
        format!("{}\n{kind}\n{}", self.maker, *nth - 1)
    }

    fn origin_of(&mut self, kind: Kind, id: &str) -> String {
        let key = key_of(kind, id, "");
        let Some(copy) = self.copies.shift_remove(&key) else {
            return self.after.get(&key).cloned().unwrap_or_else(|| nowhere(id));
        };
        let usage = self.origin_of("object", &copy.usage);
        let member = self.origin_of(copy.kind, &copy.member);
        let origin = format!("copy\n{usage}\n{member}");
        self.after.insert(key, origin.clone());
        origin
    }
}

/// `originsAfter`: what was there keeps its own, what is new is `maker`'s first, second, … thing of
/// its kind; what is made of the ids it stands for is known by those.
pub fn origins_after(
    before: &Rc<Origins>,
    ws: &Workspace,
    threads: &[Value],
    maker: &str,
) -> Rc<Origins> {
    let mut made = Made {
        maker,
        after: Origins::default(),
        counts: HashMap::default(),
        copies: IndexMap::default(),
    };
    let mut given: Option<HashSet<String>> = None;
    let mut same = true;
    // What the first box or the first line of an id has from its definition: asked of what is new alone.
    let inherited = |sysml: Option<&Value>| Some(text(sysml?, "inherited")?.to_string());
    for Here { kind, id, within } in things_of(ws, threads) {
        let key = key_of(kind, &id, &within);
        if let Some(known) = before.get(&key) {
            made.after.insert(key, known.clone());
            continue;
        }
        same = false;
        let member = match kind {
            "object" => {
                let found = ws.model.objects.iter().find(|one| one.id == id);
                found.and_then(|one| inherited(one.sysml.as_ref()))
            }
            "connection" => {
                let found = ws.model.connections.iter().find(|one| one.id == id);
                found.and_then(|one| inherited(one.sysml.as_ref()))
            }
            _ => None,
        };
        let origin = if kind == "view" && id == ROOT_VIEW_ID {
            "root".to_string()
        } else if kind == "tagGroup" || kind == "tag" {
            // Given by their names (`objectTagged`): one of a name, whoever made it.
            let mut groups = ws.tags.iter().flatten();
            let group = groups
                .find(|group| group.id == id || group.tags.iter().any(|t| t.id == id))
                .expect("the group of a tag that is there");
            let named = if kind == "tagGroup" {
                format!("named\n{}", folded(&group.name))
            } else {
                let tag = group.tags.iter().find(|t| t.id == id);
                let tag = tag.map_or("", |t| t.name.as_str());
                let of = made.origin_of("tagGroup", &group.id);
                format!("named\n{of}\n{}", folded(tag))
            };
            let given = given.get_or_insert_with(|| before.values().cloned().collect());
            if given.insert(named.clone()) {
                named
            } else {
                made.make(kind)
            }
        } else if let Some(inside) = inside_of(&id).filter(|_| kind == "view") {
            format!("inside\n{}", made.origin_of("object", inside))
        } else if let Some((member, usage)) = member.and_then(|member| {
            let usage = id.strip_suffix(&format!("__{member}"))?.to_string();
            Some((member, usage))
        }) {
            made.copies.insert(
                key,
                Copied {
                    kind,
                    usage,
                    member,
                },
            );
            continue;
        } else {
            made.make(kind)
        };
        made.after.insert(key, origin);
    }
    let left: Vec<(Kind, String)> = made
        .copies
        .iter()
        .map(|(key, copy)| {
            let id = key.split('\n').nth(2).unwrap_or_default();
            (copy.kind, id.to_string())
        })
        .collect();
    for (kind, id) in left {
        made.origin_of(kind, &id);
    }
    if same && made.after.len() == before.len() {
        before.clone()
    } else {
        Rc::new(made.after)
    }
}

/// `hintWith`: a hint's key with the ids in it said another way: `<rule>:<object|connection>:<id>[@<view>]`.
pub fn hint_with(hint: &str, mut id: impl FnMut(Kind, &str) -> String) -> String {
    let parts = || {
        let (rule, rest) = hint.split_once(':').filter(|(rule, _)| !rule.is_empty())?;
        let (kind, rest) = rest.split_once(':')?;
        let kind = match kind {
            "object" => "object",
            "connection" => "connection",
            _ => return None,
        };
        let (element, view) = match rest.split_once('@') {
            Some((element, view)) => (element, Some(view)),
            None => (rest, None),
        };
        (!element.is_empty()).then_some((rule, kind, element, view))
    };
    let Some((rule, kind, element, view)) = parts() else {
        return hint.to_string();
    };
    let element = id(kind, element);
    let at = view.map_or(String::new(), |view| format!("@{}", id("view", view)));
    format!("{rule}:{kind}:{element}{at}")
}

struct Reading<'a> {
    shot: &'a Shot,
    facts: Facts,
}

/// What is said of one thing (`about`).
struct About {
    here: Here,
    view: Option<String>,
    origin: String,
    on: String,
}

impl Reading<'_> {
    fn origin_of(&self, kind: &str, id: &str, within: &str) -> String {
        let known = self.shot.origins.get(&key_of(kind, id, within));
        known.cloned().unwrap_or_else(|| nowhere(id))
    }

    fn about(&mut self, kind: Kind, id: &str, within: &str, view: Option<&str>) -> About {
        let about = About {
            here: Here {
                kind,
                id: id.to_string(),
                within: within.to_string(),
            },
            view: view.map(str::to_string),
            origin: if kind == "workspace" {
                "workspace".to_string()
            } else {
                self.origin_of(kind, id, within)
            },
            on: view.map_or(String::new(), |view| self.origin_of("view", view, "")),
        };
        let origin = about.origin.clone();
        self.say(&about, "", origin, None, None);
        about
    }

    fn say(
        &mut self,
        about: &About,
        field: &str,
        value: String,
        raw: Option<Value>,
        more: Option<&str>,
    ) {
        let mut names = vec![about.origin.clone()];
        if about.view.is_some() {
            names.push(about.on.clone());
        }
        names.extend(more.map(str::to_string));
        self.facts.all.insert(
            format!("{}\n\n{}\n\n{field}", about.origin, about.on),
            Rc::new(Fact {
                about: about.here.clone(),
                field: field.to_string(),
                value,
                raw,
                view: about.view.clone(),
                names,
            }),
        );
    }

    /// A field that names another thing.
    fn refer(&mut self, about: &About, field: &str, kind: &str, id: Option<&str>, within: &str) {
        let Some(id) = id else { return };
        let to = self.origin_of(kind, id, within);
        self.say(about, field, to.clone(), Some(json!(id)), Some(&to));
    }

    /// A field that names others in no order that says anything: one fact each.
    fn hold(&mut self, about: &About, field: &str, kind: &str, ids: &[Value]) {
        for id in ids.iter().filter_map(Value::as_str) {
            let to = self.origin_of(kind, id, "");
            let field = format!("{field}\n{to}");
            self.say(about, &field, to.clone(), Some(json!(id)), Some(&to));
        }
    }

    /// The fields that name nothing, those of the objects in them one by one.
    fn tell(&mut self, about: &About, value: &Value, but: &[&str], path: &str) {
        let Some(fields) = value.as_object() else {
            return;
        };
        for (key, said) in sorted(fields) {
            let field = format!("{path}{key}");
            if but.contains(&field.as_str()) {
                continue;
            }
            if said.as_object().is_some_and(|inner| !inner.is_empty()) {
                self.tell(about, said, but, &format!("{field}."));
            } else {
                self.say(about, &field, canonical(said), Some(said.clone()), None);
            }
        }
    }

    fn order(&mut self, list: String, origin: &str) {
        self.facts
            .orders
            .entry(list)
            .or_default()
            .push(origin.to_string());
    }

    fn of(shot: &Shot) -> Facts {
        let mut reading = Reading {
            shot,
            facts: Facts::default(),
        };
        let ws = shot.json();
        reading.whole(ws);
        for object in list(&ws["model"], "objects") {
            reading.object(ws, object);
        }
        for connection in list(&ws["model"], "connections") {
            let id = id_of(connection);
            let said = reading.about("connection", &id, "", None);
            reading.refer(&said, "from", "object", text(connection, "from"), "");
            reading.refer(&said, "to", "object", text(connection, "to"), "");
            let member = deep(connection, &["sysml", "inherited"]).and_then(Value::as_str);
            reading.refer(&said, "sysml.inherited", "connection", member, "");
            reading.tell(
                &said,
                connection,
                &["id", "from", "to", "sysml.inherited"],
                "",
            );
            reading.order("connections".into(), &said.origin);
        }
        for view in list(ws, "views") {
            reading.view(view);
        }
        reading.tags_and_decisions(ws);
        for (id, interaction) in record(ws, "interactions") {
            reading.interaction(id, interaction);
        }
        for source in list(ws, "sysmlSources") {
            let said = reading.about("source", &id_of(source), "", None);
            reading.refer(&said, "view", "view", text(source, "view"), "");
            reading.tell(&said, source, &["id", "view"], "");
        }
        for set in list(ws, "iconSets") {
            let id = text(set, "prefix").unwrap_or_default();
            let said = reading.about("iconSet", id, "", None);
            reading.tell(&said, set, &[], "");
        }
        for thread in shot.threads.iter() {
            reading.thread(thread);
        }
        reading.facts
    }

    fn whole(&mut self, ws: &Value) {
        let whole = self.about("workspace", "", "", None);
        let hints = ws.get("hints").unwrap_or(&Value::Null);
        for set in list(hints, "off").iter().filter_map(Value::as_str) {
            let field = format!("off\n{set}");
            self.say(&whole, &field, set.into(), Some(json!(set)), None);
        }
        for hint in list(hints, "ignored").iter().filter_map(Value::as_str) {
            let known = hint_with(hint, |kind, id| self.origin_of(kind, id, ""));
            let field = format!("ignored\n{known}");
            self.say(&whole, &field, known, Some(json!(hint)), None);
        }
        let key = ws.get("key").unwrap_or(&Value::Null);
        for (entry, meaning) in record(key, "meanings") {
            let said = meaning.as_str().unwrap_or_default().to_string();
            let field = format!("meaning\n{entry}");
            self.say(&whole, &field, said, Some(meaning.clone()), None);
        }
    }

    fn object(&mut self, ws: &Value, object: &Value) {
        let said = self.about("object", &id_of(object), "", None);
        self.refer(&said, "parent", "object", text(object, "parent"), "");
        // One tag of each group at most: another of the same group is another value.
        for id in list(object, "tags").iter().filter_map(Value::as_str) {
            let group = list(ws, "tags")
                .iter()
                .find(|g| list(g, "tags").iter().any(|t| text(t, "id") == Some(id)))
                .map_or(String::new(), |g| self.origin_of("tagGroup", &id_of(g), ""));
            let tag = self.origin_of("tag", id, "");
            let field = format!("tag\n{group}");
            self.say(&said, &field, tag.clone(), Some(json!(id)), Some(&tag));
        }
        for (field, path, kind) in [
            (
                "uml.interaction",
                &["uml", "interaction"][..],
                "interaction",
            ),
            ("uml.connection", &["uml", "connection"], "connection"),
            (
                "sysml.origin.source",
                &["sysml", "origin", "source"],
                "source",
            ),
            ("sysml.inherited", &["sysml", "inherited"], "object"),
        ] {
            let id = deep(object, path).and_then(Value::as_str);
            self.refer(&said, field, kind, id, "");
        }
        self.tell(
            &said,
            object,
            &[
                "id",
                "parent",
                "tags",
                "uml.interaction",
                "uml.connection",
                "sysml.origin.source",
                "sysml.inherited",
            ],
            "",
        );
        self.order("objects".into(), &said.origin);
    }

    fn view(&mut self, view: &Value) {
        let id = id_of(view);
        let said = self.about("view", &id, "", None);
        self.order("views".into(), &said.origin);
        self.refer(&said, "scope", "object", text(view, "scope"), "");
        self.refer(&said, "context", "object", text(view, "context"), "");
        let interaction = text(view, "interaction");
        self.refer(&said, "interaction", "interaction", interaction, "");
        let within = deep(view, &["sysml", "within"]).and_then(Value::as_str);
        self.refer(&said, "sysml.within", "view", within, "");
        let source = deep(view, &["sysml", "origin", "source"]).and_then(Value::as_str);
        self.refer(&said, "sysml.origin.source", "source", source, "");
        self.hold(
            &said,
            "connections",
            "connection",
            list(view, "connections"),
        );
        self.hold(&said, "deployed", "object", list(view, "deployed"));
        self.hold(&said, "around", "object", list(view, "around"));
        self.hold(&said, "leftOff", "object", list(view, "leftOff"));
        let sysml = view.get("sysml").unwrap_or(&Value::Null);
        for undecided in list(sysml, "undecided") {
            let mut why = undecided.as_object().cloned().unwrap_or_default();
            why.shift_remove("box");
            let of = text(undecided, "box").unwrap_or_default();
            let of = self.origin_of("object", of, "");
            let field = format!("undecided\n{of}\n{}", canonical(&Value::Object(why)));
            self.say(
                &said,
                &field,
                "so".into(),
                Some(undecided.clone()),
                Some(&of),
            );
        }
        self.tell(
            &said,
            view,
            &[
                "id",
                "scope",
                "context",
                "interaction",
                "sysml.within",
                "sysml.origin.source",
                "sysml.undecided",
                "connections",
                "deployed",
                "around",
                "leftOff",
                "positions",
                "sizes",
                "attached",
                "groups",
                "flow.steps",
            ],
            "",
        );
        for (object, at) in record(view, "positions") {
            let card = self.about("object", object, "", Some(&id));
            self.say(&card, "place", canonical(at), Some(at.clone()), None);
            if let Some(size) = deep(view, &["sizes", object]) {
                self.say(&card, "size", canonical(size), Some(size.clone()), None);
            }
            let on = deep(view, &["attached", object]).and_then(Value::as_str);
            self.refer(&card, "stuckOn", "object", on, "");
        }
        for frame in list(view, "groups") {
            let one = self.about("frame", &id_of(frame), &id, None);
            self.refer(&one, "parent", "frame", text(frame, "parent"), &id);
            // A card stands in one frame at most: in another, that is another value of the card's.
            for member in list(frame, "members").iter().filter_map(Value::as_str) {
                let card = self.about("object", member, "", Some(&id));
                self.refer(&card, "frame", "frame", text(frame, "id"), &id);
            }
            self.tell(&one, frame, &["id", "parent", "members"], "");
            self.order(format!("frames\n{}", said.origin), &one.origin);
        }
        let Some(flow) = view.get("flow") else { return };
        self.say(&said, "flow", "so".into(), Some(json!(true)), None);
        for step in list(flow, "steps") {
            let one = self.about("step", &id_of(step), &id, None);
            let along = text(step, "connection");
            self.refer(&one, "connection", "connection", along, "");
            self.tell(&one, step, &["id", "connection"], "");
            self.order(format!("steps\n{}", said.origin), &one.origin);
        }
    }

    fn tags_and_decisions(&mut self, ws: &Value) {
        for group in list(ws, "tags") {
            let id = id_of(group);
            let said = self.about("tagGroup", &id, "", None);
            self.tell(&said, group, &["id", "tags"], "");
            self.order("tagGroups".into(), &said.origin);
            for tag in list(group, "tags") {
                let one = self.about("tag", &id_of(tag), "", None);
                self.refer(&one, "group", "tagGroup", Some(&id), "");
                self.tell(&one, tag, &["id"], "");
                self.order(format!("tags\n{}", said.origin), &one.origin);
            }
        }
        for decision in list(ws, "decisions") {
            let id = number(decision, "number").unwrap_or_default();
            let said = self.about("decision", &id, "", None);
            let by = number(decision, "supersededBy");
            self.refer(&said, "supersededBy", "decision", by.as_deref(), "");
            self.hold(&said, "boxes", "object", list(decision, "boxes"));
            let lines = list(decision, "connections");
            self.hold(&said, "connections", "connection", lines);
            let but = ["number", "supersededBy", "boxes", "connections"];
            self.tell(&said, decision, &but, "");
        }
    }

    fn interaction(&mut self, id: &str, interaction: &Value) {
        let said = self.about("interaction", id, "", None);
        for lifeline in list(interaction, "lifelines") {
            let object = text(lifeline, "object").unwrap_or_default();
            let of = self.origin_of("object", object, "");
            let field = format!("lifeline\n{of}");
            self.say(&said, &field, of.clone(), Some(json!(object)), Some(&of));
            if let Some(timeline) = text(lifeline, "timeline") {
                let field = format!("timeline\n{of}");
                self.say(
                    &said,
                    &field,
                    timeline.into(),
                    Some(json!(timeline)),
                    Some(&of),
                );
            }
            self.order(format!("lifelines\n{}", said.origin), &of);
        }
        for Placed { fragment, around } in fragments_of(interaction) {
            let kind = kind_of_fragment(fragment);
            let one = self.about(kind, &id_of(fragment), id, None);
            self.order(format!("fragments\n{}", said.origin), &one.origin);
            if let Some((around, operand)) = around {
                let value = format!("{}\n{operand}", self.origin_of("fragment", around, id));
                let raw = json!({ "id": around, "operand": operand });
                self.say(&one, "in", value, Some(raw), None);
            }
            if kind == "fragment" {
                self.hold(&one, "covers", "object", list(fragment, "covers"));
                let of = text(fragment, "interaction");
                self.refer(&one, "interaction", "interaction", of, "");
                let guards = list(fragment, "operands")
                    .iter()
                    .map(|operand| operand.get("guard").cloned().unwrap_or(Value::Null));
                let guards = Value::Array(guards.collect());
                self.say(&one, "guards", canonical(&guards), Some(guards), None);
                let but = ["id", "covers", "interaction", "operands"];
                self.tell(&one, fragment, &but, "");
            } else {
                self.refer(&one, "from", "object", text(fragment, "from"), "");
                self.refer(&one, "to", "object", text(fragment, "to"), "");
                let along = text(fragment, "connection");
                self.refer(&one, "connection", "connection", along, "");
                let gate = deep(fragment, &["gate", "ref"]).and_then(Value::as_str);
                self.refer(&one, "gate.ref", "fragment", gate, id);
                let but = ["id", "from", "to", "connection", "gate.ref"];
                self.tell(&one, fragment, &but, "");
            }
        }
        for (field, kind) in [
            ("stateChanges", "stateChange"),
            ("timeConstraints", "timeConstraint"),
        ] {
            for item in list(interaction, field) {
                let one = self.about(kind, &id_of(item), id, None);
                self.refer(&one, "lifeline", "object", text(item, "lifeline"), "");
                self.tell(&one, item, &["id", "lifeline"], "");
            }
        }
    }

    fn thread(&mut self, thread: &Value) {
        let said = self.about("thread", &id_of(thread), "", None);
        self.refer(&said, "view", "view", text(thread, "view"), "");
        let card = deep(thread, &["card", "object"]).and_then(Value::as_str);
        self.refer(&said, "card", "object", card, "");
        let at = thread.get("at").cloned().unwrap_or(Value::Null);
        let offset = deep(thread, &["card", "offset"]).unwrap_or(&Value::Null);
        let value = canonical(&json!([at, offset]));
        self.say(&said, "at", value, Some(at), None);
        // Who resolved it, and when, is no matter where both did.
        if let Some(resolved) = thread.get("resolved") {
            self.say(&said, "resolved", "so".into(), Some(resolved.clone()), None);
        }
        for comment in list(thread, "comments") {
            let field = format!("comment\n{}", id_of(comment));
            let raw = comment.get("text").cloned();
            self.say(&said, &field, canonical(comment), raw, None);
        }
    }
}

/// `thingOf`: the thing of a fact as a person knows it, in the workspace it was read from.
pub fn thing_of(fact: &Fact, shot: &Shot) -> Value {
    let ws = shot.json();
    let Here { kind, id, within } = &fact.about;
    let by_id = |items: &'_ [Value], id: &str| -> Option<Value> {
        items
            .iter()
            .find(|one| text(one, "id") == Some(id))
            .cloned()
    };
    let called = |id: Option<&str>| {
        let object = by_id(list(&ws["model"], "objects"), id?)?;
        text(&object, "name").map(str::to_string)
    };
    let view_named = |id: &str| {
        let view = by_id(list(ws, "views"), id)?;
        let name = text(&view, "name").map(str::to_string);
        name.or_else(|| called(text(&view, "scope")))
    };
    let mut thing = Map::new();
    let mut put = |key: &str, value: Option<String>| {
        if let Some(value) = value {
            thing.insert(key.into(), Value::String(value));
        }
    };
    put("kind", Some((*kind).to_string()));
    put("id", Some(id.clone()));
    let in_view = |items: &[&str]| {
        let view = by_id(list(ws, "views"), within)?;
        by_id(deep(&view, items)?.as_array()?, id)
    };
    match *kind {
        "object" => put("name", called(Some(id))),
        "connection" => {
            if let Some(line) = by_id(list(&ws["model"], "connections"), id) {
                put("name", text(&line, "label").map(str::to_string));
                put("from", called(text(&line, "from")));
                put("to", called(text(&line, "to")));
            }
        }
        "view" => put("name", view_named(id)),
        "frame" => put(
            "name",
            in_view(&["groups"]).and_then(|one| text(&one, "name").map(str::to_string)),
        ),
        "step" => put(
            "name",
            in_view(&["flow", "steps"]).and_then(|one| text(&one, "text").map(str::to_string)),
        ),
        "tagGroup" => put(
            "name",
            by_id(list(ws, "tags"), id).and_then(|one| text(&one, "name").map(str::to_string)),
        ),
        "tag" => {
            let tag = list(ws, "tags")
                .iter()
                .find_map(|group| by_id(list(group, "tags"), id));
            put(
                "name",
                tag.and_then(|one| text(&one, "name").map(str::to_string)),
            );
        }
        "decision" => {
            let decision = list(ws, "decisions")
                .iter()
                .find(|one| number(one, "number").as_ref() == Some(id));
            put(
                "name",
                decision.and_then(|one| text(one, "title").map(str::to_string)),
            );
        }
        "message" => {
            let interaction = deep(ws, &["interactions", within]);
            let message = interaction.and_then(|interaction| {
                fragments_of(interaction)
                    .into_iter()
                    .map(|placed| placed.fragment)
                    .find(|one| text(one, "id") == Some(id) && kind_of_fragment(one) == "message")
            });
            if let Some(message) = message {
                put("name", text(message, "text").map(str::to_string));
                put("from", called(text(message, "from")));
                put("to", called(text(message, "to")));
            }
        }
        "iconSet" => {
            let set = list(ws, "iconSets")
                .iter()
                .find(|one| text(one, "prefix") == Some(id));
            put(
                "name",
                set.and_then(|one| text(one, "name").map(str::to_string)),
            );
        }
        _ => {}
    }
    let on = match *kind {
        "frame" | "step" => Some(within),
        _ => fact.view.as_ref(),
    };
    if let Some(on) = on {
        let mut view = Map::new();
        view.insert("id".into(), json!(on));
        if let Some(name) = view_named(on) {
            view.insert("name".into(), json!(name));
        }
        thing.insert("view".into(), Value::Object(view));
    }
    Value::Object(thing)
}
