//! What a part usage has because its definition has it (J152, `packages/model/src/sysml/inherited.ts`):
//! `part sensing : Sensing` has the parts, ports and junctions `Sensing` owns, and the
//! interconnection lines between them, as boxes and lines the model keeps. Run after every change
//! (`keptInheritedFeatures`), before the ports are stuck back on their boxes' borders.

use std::borrow::Cow;
use std::collections::VecDeque;

use serde_json::Value;

use crate::boxes;
use crate::event::Applied;
use crate::js;
use crate::model::{Connection, ModelObject, Point, Record, Size, View, Workspace};
use crate::quick::{HashMap, HashSet, IndexMap};
use crate::shared::Shared;
use crate::sysml;
use crate::sysml_data;
use crate::uml;

/// What joins a usage's id and its member's into the id of the copy.
const JOIN: &str = "__";

/// How deep copies of copies go.
const DEPTH: usize = 8;

/// `isInherited`: a box or a line a usage has from its definition, marked by `sysml.inherited`.
pub fn is_inherited(sysml: Option<&Value>) -> bool {
    sysml.is_some_and(|s| s.get("inherited").is_some())
}

fn object_inherited(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| is_inherited(o.sysml.as_ref()))
}

/// The metaclasses of a def's members a usage gets a copy of.
fn copied(sysml: Option<&Value>) -> bool {
    let metaclass = sysml_data::metaclass(sysml);
    matches!(metaclass, Some("PartUsage" | "PortUsage")) || sysml_data::is_junction(metaclass)
}

fn text<'v>(sysml: Option<&'v Value>, key: &str) -> Option<&'v str> {
    sysml.and_then(|s| s.get(key)).and_then(Value::as_str)
}

fn is_typed_usage(object: &ModelObject) -> bool {
    let sysml = object.sysml.as_ref();
    sysml_data::metaclass(sysml) == Some("PartUsage")
        && sysml.is_some_and(|s| s.get("type").is_some())
}

/// The same, as `JSON.stringify` writes both.
fn same_json<T: serde::Serialize>(a: &T, b: &T) -> bool {
    serde_json::to_string(a).ok() == serde_json::to_string(b).ok()
}

/// A line terminator, which a regular expression's `.` does not match.
fn ends_line(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// Where a quoted piece `'(?:[^'\\]|\\.)*'` that starts at `from` ends, the closing quote's index.
fn quoted_end(chars: &[char], from: usize) -> Option<usize> {
    let mut i = from + 1;
    while i < chars.len() {
        match chars[i] {
            '\'' => return Some(i),
            '\\' => {
                if i + 1 < chars.len() && !ends_line(chars[i + 1]) {
                    i += 2;
                } else {
                    return None;
                }
            }
            _ => i += 1,
        }
    }
    None
}

/// The pieces a pattern `'(?:[^'\\]|\\.)*'|<run>` matches in a text, a run being what `run` takes.
fn pieces(said: &str, run: impl Fn(char) -> bool) -> Vec<String> {
    let chars: Vec<char> = said.chars().collect();
    let mut found = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\''
            && let Some(end) = quoted_end(&chars, i)
        {
            found.push(chars[i..=end].iter().collect());
            i = end + 1;
        } else if run(chars[i]) {
            let start = i;
            while i < chars.len() && run(chars[i]) {
                i += 1;
            }
            found.push(chars[start..i].iter().collect());
        } else {
            i += 1;
        }
    }
    found
}

/// A quoted piece without its quotes, `/^'(.*)'$/`: none where a line ends in it.
fn unquoted(piece: &str) -> Option<&str> {
    let inner = piece.strip_prefix('\'')?.strip_suffix('\'')?;
    (!inner.chars().any(ends_line)).then_some(inner)
}

/// `/\\(.)/g` → `$1`.
fn unescaped(said: &str) -> String {
    let chars: Vec<char> = said.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\\' && i + 1 < chars.len() && !ends_line(chars[i + 1]) {
            out.push(chars[i + 1]);
            i += 2;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}

/// `segmentsOf`: the names of a qualified name, `A::'B c'::C`, without quotes.
pub fn segments_of(name: &str) -> Vec<String> {
    // `[^:']+` and `:(?!:)`, the latter matched to be left out; `::` leaves its first colon behind.
    let chars: Vec<char> = name.chars().collect();
    let mut found = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\''
            && let Some(end) = quoted_end(&chars, i)
        {
            found.push(chars[i..=end].iter().collect::<String>());
            i = end + 1;
        } else if chars[i] != ':' && chars[i] != '\'' {
            let start = i;
            while i < chars.len() && chars[i] != ':' && chars[i] != '\'' {
                i += 1;
            }
            found.push(chars[start..i].iter().collect());
        } else {
            i += 1;
        }
    }
    found
        .into_iter()
        .map(|piece| match unquoted(&piece) {
            Some(inner) => unescaped(inner),
            None => js::trim(&piece).to_string(),
        })
        .filter(|segment| !segment.is_empty())
        .collect()
}

/// `stepsOf`: the steps of a chain, `a.'b c'.d`, quoted ones with their quotes.
pub fn steps_of(chain: &str) -> Vec<String> {
    pieces(chain, |c| c != '.' && c != '\'' && !js::is_space(c))
}

/// The workspace with what its part usages inherit from their definitions, kept in step.
pub fn kept_inherited_features(before: &Workspace, after: Workspace) -> Applied<Workspace> {
    let all = &after.model.objects;
    if !all
        .iter()
        .any(|o| is_inherited(o.sysml.as_ref()) || is_typed_usage(o))
    {
        return Ok(after);
    }
    // A change of the views alone changes no copy: only where they stand.
    if before.model == after.model {
        return shown_on(before, after);
    }
    let by_id: HashMap<&str, &ModelObject> = all.iter().map(|o| (o.id.as_str(), &**o)).collect();
    let own: Vec<&ModelObject> = all
        .iter()
        .map(|o| &**o)
        .filter(|o| !is_inherited(o.sysml.as_ref()))
        .collect();
    let mut own_children: HashMap<&str, Vec<&ModelObject>> = HashMap::default();
    for object in &own {
        if let Some(parent) = object.parent.as_deref() {
            own_children.entry(parent).or_default().push(object);
        }
    }
    let definitions: Vec<&ModelObject> = own
        .iter()
        .copied()
        .filter(|o| sysml_data::metaclass(o.sysml.as_ref()) == Some("PartDefinition"))
        .collect();

    let mut wanted: IndexMap<String, ModelObject> = IndexMap::default();
    let mut typed: Vec<(ModelObject, String)> = Vec::new();
    let mut todo: VecDeque<(ModelObject, HashSet<String>, usize)> = VecDeque::new();
    for usage in own.iter().filter(|o| is_typed_usage(o)) {
        // A part in a def typed by that def, or one around it, would hold itself.
        let seen = ancestry(&usage.id, &|id| by_id.get(id).copied(), all.len())
            .into_iter()
            .filter(|o| sysml_data::metaclass(o.sysml.as_ref()) == Some("PartDefinition"))
            .map(|o| o.id.clone())
            .collect();
        todo.push_back(((*usage).clone(), seen, 0));
    }
    while let Some((usage, seen, depth)) = todo.pop_front() {
        let Some(definition) = definition_of(&usage, &definitions, &by_id, &wanted, all.len())
        else {
            continue;
        };
        if seen.contains(&definition.id) || depth >= DEPTH {
            continue;
        }
        typed.push((usage.clone(), definition.id.clone()));
        let taken: HashSet<&str> = own_children
            .get(usage.id.as_str())
            .into_iter()
            .flatten()
            .map(|o| o.name.as_str())
            .collect();
        let mut deeper = seen.clone();
        deeper.insert(definition.id.clone());
        let mut copy = Copier {
            usage: &usage.id,
            by_id: &by_id,
            own_children: &own_children,
            wanted: &mut wanted,
            todo: &mut todo,
            deeper: &deeper,
            depth,
        };
        for member in own_children
            .get(definition.id.as_str())
            .into_iter()
            .flatten()
        {
            if copied(member.sysml.as_ref()) && !taken.contains(member.name.as_str()) {
                copy.copy(member, &usage.id);
            }
        }
    }

    // The boxes: those of its own as they are, each copy as its member says it, where it was.
    let mut changed = false;
    let mut kept: Vec<Shared<ModelObject>> = Vec::new();
    for object in all {
        if !is_inherited(object.sysml.as_ref()) {
            kept.push(object.clone());
        } else if let Some(made) = wanted.get(&object.id) {
            let same = same_json(made, object);
            kept.push(if same {
                object.clone()
            } else {
                made.clone().into()
            });
            changed |= !same;
        }
    }
    let had: HashSet<&str> = all.iter().map(|o| o.id.as_str()).collect();
    for made in wanted.values() {
        if !had.contains(made.id.as_str()) {
            kept.push(made.clone().into());
        }
    }
    changed |= kept.len() != all.len();
    let gone: Vec<String> = all
        .iter()
        .filter(|o| is_inherited(o.sysml.as_ref()) && !wanted.contains_key(&o.id))
        .map(|o| o.id.clone())
        .collect();
    let final_by_id: HashMap<&str, &ModelObject> =
        kept.iter().map(|o| (o.id.as_str(), &**o)).collect();
    let mut children: HashMap<&str, Vec<&ModelObject>> = HashMap::default();
    for object in &kept {
        if let Some(parent) = object.parent.as_deref() {
            children.entry(parent).or_default().push(object);
        }
    }
    let lines = Lines {
        by_id: &by_id,
        final_by_id: &final_by_id,
        children: &children,
        all: all.len(),
    };

    let own_lines: Vec<Connection> = after
        .model
        .connections
        .iter()
        .filter(|c| !is_inherited(c.sysml.as_ref()))
        .map(|c| lines.retargeted(c))
        .collect();
    // A def's lines between its members, on each usage typed by it.
    let mut wanted_lines: IndexMap<String, Connection> = IndexMap::default();
    for (usage, definition) in &typed {
        for line in &own_lines {
            let Some(said) = line.sysml.as_ref() else {
                continue;
            };
            if !sysml_data::is_interconnection_connection(sysml_data::metaclass(Some(said)))
                || !lines.within(&line.from, definition)
                || !lines.within(&line.to, definition)
            {
                continue;
            }
            let (from, to) = (
                format!("{}{JOIN}{}", usage.id, line.from),
                format!("{}{JOIN}{}", usage.id, line.to),
            );
            if !final_by_id.contains_key(from.as_str()) || !final_by_id.contains_key(to.as_str()) {
                continue;
            }
            let mut sysml = said.clone();
            if let Some(map) = sysml.as_object_mut() {
                map.insert("inherited".into(), Value::String(line.id.clone()));
            }
            let made = Connection {
                id: format!("{}{JOIN}{}", usage.id, line.id),
                from,
                to,
                sysml: Some(sysml),
                ..line.clone()
            };
            wanted_lines.insert(made.id.clone(), lines.retargeted(&made));
        }
    }
    let mut connections: Vec<Shared<Connection>> = Vec::new();
    let mut next_own = own_lines.into_iter();
    for line in &after.model.connections {
        if !is_inherited(line.sysml.as_ref()) {
            connections.push(next_own.next().expect("a line of its own").into());
        } else if let Some(made) = wanted_lines.get(&line.id) {
            connections.push(if same_json(made, line) {
                line.clone()
            } else {
                made.clone().into()
            });
        }
    }
    let drawn: HashSet<&str> = after
        .model
        .connections
        .iter()
        .map(|c| c.id.as_str())
        .collect();
    for made in wanted_lines.values() {
        if !drawn.contains(made.id.as_str()) {
            connections.push(made.clone().into());
        }
    }
    changed |= connections.len() != after.model.connections.len()
        || connections
            .iter()
            .zip(&after.model.connections)
            .any(|(line, was)| line != was);
    let gone_lines: Vec<String> = after
        .model
        .connections
        .iter()
        .filter(|c| is_inherited(c.sysml.as_ref()) && !wanted_lines.contains_key(&c.id))
        .map(|c| c.id.clone())
        .collect();
    if !changed {
        return Ok(after);
    }

    let mut result = after.clone();
    result.model.objects = kept.clone().into();
    result.model.connections = connections.into();
    // What went goes from every view, and with it the views inside it.
    if !gone.is_empty() {
        let kept_ids: HashSet<&str> = kept.iter().map(|o| o.id.as_str()).collect();
        let mut with_gone = result.clone();
        with_gone.model.objects.extend(
            all.iter()
                .filter(|o| gone.contains(&o.id) && !kept_ids.contains(o.id.as_str()))
                .cloned(),
        );
        let removed = boxes::remove_objects(&with_gone, &gone).into_owned();
        result.model = removed.model;
        result.views = removed.views;
    }
    if !gone_lines.is_empty() {
        let removed = boxes::remove_connections(&result, &gone_lines).into_owned();
        result.model = removed.model;
        result.views = removed.views;
    }
    shown_on(before, result)
}

/// The boxes a box stands in, the nearest first, by a lookup of boxes.
fn ancestry<'w>(
    id: &str,
    get: &dyn Fn(&str) -> Option<&'w ModelObject>,
    bound: usize,
) -> Vec<&'w ModelObject> {
    let mut up = Vec::new();
    let mut at = get(id).and_then(|o| get(o.parent.as_deref().unwrap_or("")));
    while let Some(here) = at
        && up.len() <= bound
    {
        up.push(here);
        at = get(here.parent.as_deref().unwrap_or(""));
    }
    up
}

/// The part def a usage is typed by, as its type names it: the one nearest the usage where several
/// have the name.
fn definition_of<'w>(
    usage: &ModelObject,
    definitions: &[&'w ModelObject],
    by_id: &HashMap<&str, &'w ModelObject>,
    wanted: &IndexMap<String, ModelObject>,
    all: usize,
) -> Option<&'w ModelObject> {
    let said = text(usage.sysml.as_ref(), "type")?;
    let segments = segments_of(said);
    let last = segments.last().map(String::as_str);
    let own_only = |id: &str| by_id.get(id).copied();
    let bound = all + wanted.len();
    let path = &segments[..segments.len().saturating_sub(1)];
    let named: Vec<&ModelObject> = definitions
        .iter()
        .copied()
        .filter(|d| {
            (Some(d.name.as_str()) == last || text(d.sysml.as_ref(), "shortName") == last) && {
                let up = ancestry(&d.id, &own_only, bound);
                path.iter().enumerate().all(|(at, segment)| {
                    up.get(path.len() - 1 - at)
                        .is_some_and(|o| &o.name == segment)
                })
            }
        })
        .collect();
    if named.len() < 2 {
        return named.first().copied();
    }
    // The usage may be a copy: its owners are copies too, or boxes of its own.
    let own_or_wanted =
        |id: &str| -> Option<&ModelObject> { wanted.get(id).or_else(|| by_id.get(id).copied()) };
    let around: HashSet<&str> = ancestry(&usage.id, &own_or_wanted, bound)
        .into_iter()
        .map(|o| o.id.as_str())
        .collect();
    let near = |d: &ModelObject| {
        ancestry(&d.id, &own_only, bound)
            .iter()
            .position(|o| around.contains(o.id.as_str()))
            .unwrap_or(usize::MAX)
    };
    named.into_iter().min_by_key(|d| near(d))
}

/// What makes the copies of a def's members for one usage.
struct Copier<'c, 'w> {
    usage: &'c str,
    by_id: &'c HashMap<&'w str, &'w ModelObject>,
    own_children: &'c HashMap<&'w str, Vec<&'w ModelObject>>,
    wanted: &'c mut IndexMap<String, ModelObject>,
    todo: &'c mut VecDeque<(ModelObject, HashSet<String>, usize)>,
    deeper: &'c HashSet<String>,
    depth: usize,
}

impl Copier<'_, '_> {
    fn copy(&mut self, member: &ModelObject, parent: &str) {
        let mut sysml = member.sysml.clone().unwrap_or(Value::Null);
        if let Some(map) = sysml.as_object_mut() {
            map.shift_remove("origin");
            map.shift_remove("unmapped");
            map.insert("inherited".into(), Value::String(member.id.clone()));
        }
        let made = ModelObject {
            id: format!("{}{JOIN}{}", self.usage, member.id),
            kind: member.kind.clone(),
            name: member.name.clone(),
            parent: Some(parent.to_string()),
            sysml: Some(sysml),
            ..ModelObject::default()
        };
        // One of its own that has the id already keeps it: no copy then.
        if self.wanted.contains_key(&made.id)
            || self
                .by_id
                .get(made.id.as_str())
                .is_some_and(|o| !is_inherited(o.sysml.as_ref()))
        {
            return;
        }
        let id = made.id.clone();
        if is_typed_usage(&made) {
            self.todo
                .push_back((made.clone(), self.deeper.clone(), self.depth + 1));
        }
        self.wanted.insert(id.clone(), made);
        let own_children = self.own_children;
        for inner in own_children.get(member.id.as_str()).into_iter().flatten() {
            if copied(inner.sysml.as_ref()) {
                self.copy(inner, &id);
            }
        }
    }
}

/// What the lines are reckoned with: the boxes before and after, and what stands in each.
struct Lines<'l, 'w> {
    by_id: &'l HashMap<&'w str, &'w ModelObject>,
    final_by_id: &'l HashMap<&'w str, &'w ModelObject>,
    children: &'l HashMap<&'w str, Vec<&'w ModelObject>>,
    all: usize,
}

impl Lines<'_, '_> {
    /// The box a line's end goes to: as deep as its chain names, from where it is, or from what is
    /// left of a copy that went.
    fn deepest(&self, end: &str, chain: Option<&str>) -> String {
        let mut at = end.to_string();
        let mut steps = 0;
        while !self.final_by_id.contains_key(at.as_str())
            && let Some(parent) = self.by_id.get(at.as_str()).and_then(|o| o.parent.clone())
            && steps <= self.all
        {
            at = parent;
            steps += 1;
        }
        let Some(chain) = chain else {
            return at;
        };
        if !self.final_by_id.contains_key(at.as_str()) {
            return at;
        }
        let steps: Vec<String> = steps_of(chain)
            .into_iter()
            .map(|step| unquoted(&step).map(str::to_string).unwrap_or(step))
            .collect();
        let called = |object: Option<&&ModelObject>, name: &str| {
            object.is_some_and(|o| {
                o.name == name || text(o.sysml.as_ref(), "shortName") == Some(name)
            })
        };
        // The step the end stands for: the last one its name and its owners' names say.
        let mut found = None;
        for k in (0..steps.len()).rev() {
            let mut object = self.final_by_id.get(at.as_str());
            let mut matches = true;
            for i in (0..=k).rev() {
                if !matches {
                    break;
                }
                matches = called(object, &steps[i]);
                object = self
                    .final_by_id
                    .get(object.and_then(|o| o.parent.as_deref()).unwrap_or(""));
            }
            if matches {
                found = Some(k);
                break;
            }
        }
        let Some(found) = found else {
            return at;
        };
        for step in &steps[found + 1..] {
            let next = self
                .children
                .get(at.as_str())
                .and_then(|inside| inside.iter().find(|child| called(Some(child), step)));
            let Some(next) = next else {
                break;
            };
            at = next.id.clone();
        }
        at
    }

    /// The chain down to an inherited box from the box of its own it stands in: `sensing.sensor.dataOut`.
    fn chain_to(&self, id: &str) -> Option<String> {
        let mut steps: Vec<String> = Vec::new();
        let mut at = self.final_by_id.get(id);
        let mut count = 0;
        while let Some(here) = at
            && count <= self.final_by_id.len()
        {
            steps.insert(
                0,
                if sysml::is_basic_name(&here.name) {
                    here.name.clone()
                } else {
                    format!("'{}'", here.name.replace('\\', "\\\\").replace('\'', "\\'"))
                },
            );
            if !is_inherited(here.sysml.as_ref()) {
                return Some(steps.join("."));
            }
            at = self.final_by_id.get(here.parent.as_deref().unwrap_or(""));
            count += 1;
        }
        None
    }

    /// A line of the interconnection view with its ends where its chains say.
    fn retargeted(&self, connection: &Connection) -> Connection {
        let Some(mut said) = connection.sysml.clone() else {
            return connection.clone();
        };
        if !sysml_data::is_interconnection_connection(sysml_data::metaclass(Some(&said))) {
            return connection.clone();
        }
        // A line of its own drawn to an inherited box keeps the chain down to it.
        if !is_inherited(Some(&said)) {
            let chain = |end: &str, key: &str| {
                (said.get(key).is_none() && object_inherited(self.final_by_id.get(end).copied()))
                    .then(|| self.chain_to(end))
                    .flatten()
            };
            let source = chain(&connection.from, "sourceChain");
            let target = chain(&connection.to, "targetChain");
            if let Some(map) = said.as_object_mut() {
                if let Some(source) = source {
                    map.insert("sourceChain".into(), Value::String(source));
                }
                if let Some(target) = target {
                    map.insert("targetChain".into(), Value::String(target));
                }
            }
        }
        let from = self.deepest(&connection.from, text(Some(&said), "sourceChain"));
        let to = self.deepest(&connection.to, text(Some(&said), "targetChain"));
        Connection {
            from,
            to,
            sysml: Some(said),
            ..connection.clone()
        }
    }

    /// Whether a box stands in a def, however deep.
    fn within(&self, id: &str, definition: &str) -> bool {
        let mut at = self.final_by_id.get(id);
        let mut steps = 0;
        while let Some(here) = at
            && steps <= self.final_by_id.len()
        {
            if here.parent.as_deref() == Some(definition) {
                return true;
            }
            at = self.final_by_id.get(here.parent.as_deref().unwrap_or(""));
            steps += 1;
        }
        false
    }
}

/// `shownOn`: the workspace with the copies new to its views on them; the same workspace when none is.
fn shown_on(before: &Workspace, after: Workspace) -> Applied<Workspace> {
    let mut views = Vec::with_capacity(after.views.len());
    let mut changed = false;
    for view in &after.views {
        match shown_view(before, &after, view)? {
            Some(shown) => {
                views.push(shown.into());
                changed = true;
            }
            None => views.push(view.clone()),
        }
    }
    if !changed {
        return Ok(after);
    }
    Ok(Workspace { views, ..after })
}

/// `shownView`: a view with the inherited lines new to it on it, where it shows both their ends;
/// on an interconnection view the copies of parts and ports new to it too, off to the right of
/// all, where the nesting (`nesting.rs`) takes them into their owners' cards.
fn shown_view(before: &Workspace, after: &Workspace, view: &View) -> Applied<Option<View>> {
    if view.flow.is_some() || view.interaction.is_some() {
        return Ok(None);
    }
    let was = before
        .views
        .iter()
        .map(|v| &**v)
        .find(|one| one.id == view.id);
    let mut positions = Cow::Borrowed(&view.positions);
    let mut sizes = Cow::Borrowed(&view.sizes);
    let interconnection = |ws: &Workspace| {
        boxes::find_view(ws, &view.id).and_then(|v| sysml::nearest_notation(ws, v))
            == Some("sysmlInterconnection")
    };
    if interconnection(after) {
        let new_notation = was.is_none() || !interconnection(before);
        let had: HashSet<&str> = before.model.objects.iter().map(|o| o.id.as_str()).collect();
        let by_id: HashMap<&str, &ModelObject> = after
            .model
            .objects
            .iter()
            .map(|o| (o.id.as_str(), &**o))
            .collect();
        let left_off = |id: &str| {
            view.left_off
                .as_ref()
                .is_some_and(|off| off.iter().any(|one| one == id))
        };
        // A copy new here: it, its owner on the view or the view to the notation.
        let arriving = |positions: &Record<Point>, object: &ModelObject| {
            let Some(parent) = object.parent.as_deref() else {
                return false;
            };
            object_inherited(Some(object))
                && !positions.contains_key(&object.id)
                && !left_off(&object.id)
                && positions.contains_key(parent)
                && !(had.contains(object.id.as_str())
                    && was.is_some_and(|was| boxes::is_placed(was, parent))
                    && !new_notation)
        };
        let shows_cards = |one: &View| one.flow.is_none() && one.interaction.is_none();
        let grown = |sizes: &mut Cow<'_, Option<Shared<Record<Size>>>>, id: &str, size: Size| {
            let now = sizes.as_ref().as_ref().and_then(|s| s.get(id)).copied();
            if now.is_some_and(|now| now.width >= size.width && now.height >= size.height) {
                return;
            }
            let wider = Size {
                width: now.map_or(0.0, |n| n.width).max(size.width),
                height: now.map_or(0.0, |n| n.height).max(size.height),
            };
            sizes
                .to_mut()
                .get_or_insert_default()
                .insert(id.to_string(), wider);
        };
        for object in &after.model.objects {
            if text(object.sysml.as_ref(), "metaclass") == Some("PortUsage")
                || !arriving(&positions, object)
            {
                continue;
            }
            // Off to the right of all, where the nesting finds it outside its owner's card and
            // takes it in; as large as its member's card on a view of the definition.
            let right = positions
                .iter()
                .map(|(id, at)| {
                    at.x + sizes
                        .as_ref()
                        .as_ref()
                        .and_then(|s| s.get(id))
                        .map_or(0.0, |s| s.width)
                })
                .fold(0.0, f64::max)
                + 200.0;
            let parent = object.parent.as_deref().expect("arriving");
            let y = positions[parent].y;
            positions
                .to_mut()
                .insert(object.id.clone(), Point { x: right, y });
            let member = text(object.sysml.as_ref(), "inherited").unwrap_or_default();
            if let Some(shown_at) = after
                .views
                .iter()
                .find(|one| shows_cards(one) && boxes::is_placed(one, member))
            {
                grown(&mut sizes, &object.id, boxes::card_size(shown_at, member));
            }
        }
        // A port where its member stands on its own box's card, on a view of that box's
        // definition, its box as large as that card: a copy's member, or the member's member.
        for port in &after.model.objects {
            if text(port.sysml.as_ref(), "metaclass") != Some("PortUsage")
                || !arriving(&positions, port)
            {
                continue;
            }
            let mut member = by_id
                .get(text(port.sysml.as_ref(), "inherited").unwrap_or_default())
                .copied();
            let mut steps = 0;
            while let Some(m) = member
                && let Some(owner) = m.parent.as_deref()
                && steps <= DEPTH
            {
                let shown_at = after.views.iter().find(|one| {
                    shows_cards(one)
                        && boxes::is_placed(one, &m.id)
                        && boxes::is_placed(one, owner)
                        && one
                            .attached
                            .as_ref()
                            .and_then(|a| a.get(&m.id))
                            .map(String::as_str)
                            == Some(owner)
                });
                if let Some(shown_at) = shown_at {
                    let (from, at) = (shown_at.positions[owner], shown_at.positions[m.id.as_str()]);
                    let parent = port.parent.as_deref().expect("arriving");
                    let on = positions[parent];
                    positions.to_mut().insert(
                        port.id.clone(),
                        Point {
                            x: on.x + at.x - from.x,
                            y: on.y + at.y - from.y,
                        },
                    );
                    sizes
                        .to_mut()
                        .get_or_insert_default()
                        .insert(port.id.clone(), boxes::card_size(shown_at, &m.id));
                    grown(&mut sizes, parent, boxes::card_size(shown_at, owner));
                    break;
                }
                member = by_id
                    .get(text(m.sysml.as_ref(), "inherited").unwrap_or_default())
                    .copied();
                steps += 1;
            }
        }
    }
    let changed = matches!(positions, Cow::Owned(_)) || matches!(sizes, Cow::Owned(_));
    let mut shown = view.clone();
    shown.positions = positions.into_owned();
    shown.sizes = sizes.into_owned();
    let shows = |on: Option<&View>, id: &str| {
        let Some(on) = on else {
            return false;
        };
        let object = boxes::object(after, id);
        boxes::is_placed(on, id)
            || (uml::is_port(object)
                && object
                    .and_then(|o| o.parent.as_deref())
                    .is_some_and(|parent| boxes::is_placed(on, parent))
                && !on
                    .left_off
                    .as_ref()
                    .is_some_and(|off| off.iter().any(|one| one == id)))
    };
    let drawn: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    let fresh: Vec<String> = after
        .model
        .connections
        .iter()
        .filter(|c| {
            is_inherited(c.sysml.as_ref())
                && !drawn.contains(c.id.as_str())
                && shows(Some(&shown), &c.from)
                && shows(Some(&shown), &c.to)
        })
        .filter(|c| {
            !before.model.connections.iter().any(|one| one.id == c.id)
                || !shows(was, &c.from)
                || !shows(was, &c.to)
        })
        .map(|c| c.id.clone())
        .collect();
    if !changed && fresh.is_empty() {
        return Ok(None);
    }
    shown.connections.extend(fresh);
    Ok(Some(shown))
}

/// The boxes a change edits in the model, by the kind of change (`EDITED`): what it is about, not
/// where it stands.
fn edited(event: &Value) -> Vec<&str> {
    let one = |key: &str| event.get(key).and_then(Value::as_str);
    let all = |key: &str, inner: Option<&str>| -> Vec<&str> {
        event
            .get(key)
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .filter_map(|item| match inner {
                        Some(inner) => item.get(inner).and_then(Value::as_str),
                        None => item.as_str(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    };
    match event.get("type").and_then(Value::as_str).unwrap_or("") {
        "objectEdited" | "objectRenamed" | "objectKindChanged" | "objectFilled"
        | "objectIconsSet" | "objectTagged" | "objectUntagged" | "portAdded" => {
            one("object").into_iter().collect()
        }
        "objectMovedInto" => one("object").into_iter().chain(one("into")).collect(),
        "objectsRemoved" => all("objects", None),
        "objectsCopied" => all("copies", Some("object")),
        _ => Vec::new(),
    }
}

/// What a box a part has from its definition stands in, and the part def that says it, where they are
/// (`inheritedFrom`).
pub(crate) fn inherited_from<'w>(
    by_id: &HashMap<&str, &'w ModelObject>,
    copy: &ModelObject,
) -> (Option<&'w ModelObject>, Option<&'w ModelObject>) {
    let get = |id: Option<&str>| by_id.get(id.unwrap_or("")).copied();
    let member = get(text(copy.sysml.as_ref(), "inherited"));
    let mut definition = member.and_then(|m| get(m.parent.as_deref()));
    let mut steps = 0;
    while let Some(here) = definition
        && sysml_data::metaclass(here.sysml.as_ref()) != Some("PartDefinition")
        && steps <= by_id.len()
    {
        definition = get(here.parent.as_deref());
        steps += 1;
    }
    (get(copy.parent.as_deref()), definition)
}

/// `inheritedChangeProblem`: why a change is not made, where it edits what a part has from its
/// definition (J152), in the words of an error card; `None` for a change it does not touch.
pub fn inherited_change_problem(ws: &Workspace, event: &Value) -> Option<String> {
    if event.get("type").and_then(Value::as_str) == Some("changesApplied") {
        return event
            .get("events")
            .and_then(Value::as_array)?
            .iter()
            .find_map(|one| inherited_change_problem(ws, one));
    }
    // A `Map` of the boxes by id: the last of an id wins.
    let by_id: HashMap<&str, &ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let get = |id: Option<&str>| by_id.get(id.unwrap_or("")).copied();
    // A box added on the view inside a copy would stand in it, where the definition says what stands.
    let inside = if event.get("type").and_then(Value::as_str) == Some("objectAdded") {
        let view = event.get("view").and_then(Value::as_str);
        ws.views
            .iter()
            .find(|v| Some(v.id.as_str()) == view)
            .and_then(|v| v.scope.as_deref())
    } else {
        None
    };
    let copy = edited(event)
        .into_iter()
        .chain(inside)
        .filter_map(|id| get(Some(id)))
        .find(|o| is_inherited(o.sysml.as_ref()))?;
    let (usage, definition) = inherited_from(&by_id, copy);
    let place = match definition {
        None => "its definition".to_string(),
        Some(d) => format!("its definition \"{}\"", d.name),
    };
    Some(format!(
        "\"{}\" is what \"{}\" has from {place}: change it there.",
        copy.name,
        usage.map_or(copy.name.as_str(), |u| u.name.as_str())
    ))
}
