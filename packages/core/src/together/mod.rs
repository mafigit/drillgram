//! Two logs of one workspace that went apart, brought together, or the entry that does not fit and
//! why: `bringTogether` of the model (diagram/bringTogether.ts), which says the rule, what the caller
//! hands in and what it does with the answer. A pure function of the two: no git, no network.
//!
//! [`facts`] is what a workspace says, of things known by the entry that made them; [`ids`] where an
//! event names things by their ids; [`places`] where a card goes whose place is taken by now;
//! [`effect`] whether an entry does the same on both sides. [`file`] is the file a log is kept in where
//! others write it too.

mod effect;
mod facts;
mod file;
mod ids;
mod places;

use std::borrow::Cow;
use std::rc::Rc;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::event::NotApplied;
use crate::events::apply_event;
use crate::from_text::from_text;
use crate::history::{AGENT, History, MAX_LOG};
use crate::model::Point;
use crate::quick::{HashMap, HashSet, IndexMap, IndexSet};
use effect::{Change, Known, Overwriting, misfit_of};
use facts::{
    Fact, Here, Origins, Shot, canonical, key_of as thing_key, origins_after, text, thing_of,
};
pub use file::log_file_json;
use ids::{is_known_change, is_known_comment, placed_by, renamed};
use places::{Moved, Sides, landed, without_places};

/// Why there is no log of both: the misfit, or what the core does not apply yet.
enum Apart {
    Misfit(Map<String, Value>),
    Unported(String),
}
type Fits<T> = Result<T, Apart>;

/// `keyOf`: an entry known again, by its id, or by what it says where it has none (`cleared`).
fn key_of(entry: &Value) -> String {
    match text(entry, "id") {
        Some(id) => format!("id {id}"),
        None => said(entry),
    }
}
/// `withoutWho`: an entry without the name of its writer, which a server puts there itself.
fn without_who(entry: &Value) -> Cow<'_, Value> {
    let mut entry = Cow::Borrowed(entry);
    if entry.get("who").is_some()
        && let Some(fields) = entry.to_mut().as_object_mut()
    {
        fields.shift_remove("who");
    }
    entry
}
/// What an entry says.
fn said(entry: &Value) -> String {
    canonical(&without_who(entry))
}
fn same_entry(a: &Value, b: &Value) -> bool {
    a == b || said(a) == said(b)
}
fn type_of(entry: &Value) -> &str {
    text(entry, "type").unwrap_or_default()
}
fn is_move(entry: &Value) -> bool {
    matches!(type_of(entry), "wentTo" | "restored")
}

/// `named`: which entry a misfit is about.
fn named(entry: &Value) -> Map<String, Value> {
    let mut named = Map::new();
    if let Some(id) = text(entry, "id") {
        named.insert("entry".into(), json!(id));
    }
    if matches!(type_of(entry), "change" | "comment")
        && let Some(kind) = entry.get("event").and_then(|event| text(event, "type"))
    {
        named.insert("change".into(), json!(kind));
    }
    named
}
fn apart<T>(reason: &str, entry: Option<&Value>) -> Fits<T> {
    let mut misfit = entry.map(named).unwrap_or_default();
    misfit.insert("reason".into(), json!(reason));
    Err(Apart::Misfit(misfit))
}

#[derive(Deserialize)]
struct Asked {
    first: Vec<Value>,
    second: Vec<Value>,
    synced: Option<Vec<Value>>,
}

/// `{first, second, synced?}` → `Together` or `Apart` as the reference answers, `{unported: why}` for
/// an entry the core does not apply yet, or `{error}`.
pub fn bring_together_json(input: &str) -> String {
    let asked: Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(error) => {
            return json!({ "error": format!("the request is no two logs: {error}") }).to_string();
        }
    };
    bring_together(&asked.first, &asked.second, asked.synced.as_deref()).to_string()
}

/// `bringTogether`.
pub fn bring_together(first: &[Value], second: &[Value], synced: Option<&[Value]>) -> Value {
    match brought(first, second, synced) {
        Ok(together) => together,
        Err(Apart::Misfit(misfit)) => json!({ "fits": false, "misfit": misfit }),
        Err(Apart::Unported(why)) => json!({ "unported": why }),
    }
}

/// The answer where one side's log is that of both.
fn alone(entries: &[Value], write: (bool, bool)) -> Value {
    let mut together = json!({
        "fits": true,
        "entries": entries,
        "write": { "first": write.0, "second": write.1 },
        "overwritten": [],
        "landed": [],
        "redoGone": [],
    });
    if write == (false, false) {
        together["same"] = json!(true);
    }
    together
}

type Keys = HashSet<String>;

/// `startOver`: one side started over since the two were synced, taken where the other is as it was then.
fn start_over(
    first: (&[Value], &Keys),
    second: (&[Value], &Keys),
    synced: &[Value],
) -> Fits<Option<Value>> {
    let knew: Keys = synced.iter().map(key_of).collect();
    let anew = |(entries, keys): (&[Value], &Keys)| {
        entries.iter().any(|entry| type_of(entry) == "cleared") && !knew.is_subset(keys)
    };
    let (one, other) = (anew(first), anew(second));
    let taken = |entries: &[Value], write: (bool, bool), side: &str| {
        let mut together = alone(entries, write);
        together["startedOver"] = json!(side);
        Ok(Some(together))
    };
    if one && *second.1 == knew {
        return taken(first.0, (false, true), "first");
    }
    if other && *first.1 == knew {
        return taken(second.0, (true, false), "second");
    }
    // Both on the same log that was started over: as any two.
    let begins = first.0.first().zip(second.0.first());
    let together = one && other && begins.is_some_and(|(a, b)| same_entry(a, b));
    if (one || other) && !together {
        return apart("startedOver", second.0.first());
    }
    Ok(None)
}

/// An entry of the first side: the workspace it was made in, and what was applied after it.
struct Played<'a> {
    entry: &'a Value,
    before: Rc<Shot>,
    applied: IndexSet<String>,
}

/// Steps back and forth in a row, which count for what they come to: undo and redo again is nothing.
struct Run<'a> {
    own: IndexSet<String>,
    joint: IndexSet<String>,
    /// The last of them that the first has too, and what was applied there after it.
    held: Option<(&'a Value, IndexSet<String>)>,
    wrong: Option<(&'a Value, &'static str)>,
}

impl Run<'_> {
    /// What was wrong with the steps, now that they are over.
    fn ended(self, now: &IndexSet<String>) -> Fits<()> {
        if let Some((entry, reason)) = self.wrong {
            return apart(reason, Some(entry));
        }
        let Some((entry, there)) = self.held else {
            return Ok(());
        };
        // Their places are each log's own: what they undid and did again is what counts.
        let undone = self.own.difference(now).all(|key| !there.contains(key));
        let redone = now.difference(&self.own).all(|key| there.contains(key));
        if undone && redone {
            Ok(())
        } else {
            apart("otherContent", Some(entry))
        }
    }
}

fn brought(first: &[Value], second: &[Value], synced: Option<&[Value]>) -> Fits<Value> {
    let has: Keys = first.iter().map(key_of).collect();
    let has_too: Keys = second.iter().map(key_of).collect();
    if let Some(synced) = synced
        && let Some(over) = start_over((first, &has), (second, &has_too), synced)?
    {
        return Ok(over);
    }
    let both = first.iter().zip(second);
    let shared = both.take_while(|(a, b)| same_entry(a, b)).count();
    if shared == second.len() {
        return Ok(alone(first, (false, first.len() > shared)));
    }
    if shared == first.len() {
        let both = [first, &second[shared..]].concat();
        return Ok(alone(&both, (true, false)));
    }
    let mut apart_since = first[shared..].iter().chain(&second[shared..]);
    if apart_since.any(|entry| type_of(entry) == "cleared") {
        return apart("startedOver", Some(&second[shared]));
    }
    if shared == 0 {
        return apart("noSharedStart", None);
    }

    let mut own = Side::new();
    for entry in &first[..shared] {
        own.play(entry)?;
    }
    let mut joint = own.clone();
    let mut theirs = Overwriting::default();
    let start = joint.shot();
    let mut played: HashMap<String, Played> = HashMap::default();
    for entry in &first[shared..] {
        let key = key_of(entry);
        let before = joint.shot();
        joint.play(entry)?;
        theirs.played(&before, &joint.shot(), has_too.contains(&key));
        let applied = if is_move(entry) {
            joint.applied()
        } else {
            IndexSet::default()
        };
        played.insert(
            key,
            Played {
                entry,
                before,
                applied,
            },
        );
    }
    theirs.settle(&start);
    let end = joint.shot();

    let mut added: Vec<Value> = Vec::new();
    let mut redo_gone: Vec<String> = Vec::new();
    // The cards that went elsewhere, by view and box as their origins.
    let mut elsewhere: IndexMap<(String, String), (&Value, Point)> = IndexMap::default();
    let mut run: Option<Run> = None;
    for entry in &second[shared..] {
        let key = key_of(entry);
        let there = played.get(&key);
        if there.is_none() && has.contains(&key) {
            return apart("otherContent", Some(entry));
        }
        let moves = is_move(entry);
        // A row ends with another entry, and where what the first has of it already ends.
        let held = run.as_ref().is_some_and(|run| run.held.is_some());
        if (!moves || (held && there.is_none()))
            && let Some(over) = run.take()
        {
            over.ended(&own.applied())?;
        }
        let before = own.shot();
        if moves && run.is_none() {
            run = Some(Run {
                own: own.applied(),
                joint: joint.applied(),
                held: None,
                wrong: None,
            });
        }
        let cut = own.play(entry)?;
        if let Some(there) = there {
            if type_of(entry) != type_of(there.entry)
                || (!moves && !held_alike(entry, &before, there))
            {
                return apart("otherContent", Some(entry));
            }
            if let Some(run) = &mut run {
                run.held = Some((entry, there.applied.clone()));
            }
            continue;
        }
        let mut lost = Vec::new();
        let mut moved: Vec<Moved> = Vec::new();
        let own_after = own.shot();
        let mut now = entry.clone();
        if let Some(run) = &mut run {
            let place = match joint.place_of(run, &own.applied()) {
                Ok(place) => {
                    run.wrong = None;
                    place
                }
                Err(reason) => {
                    let (at, reason) = *run.wrong.get_or_insert((entry, reason));
                    if type_of(entry) == "restored" {
                        return apart(reason, Some(at));
                    }
                    joint.history.cursor()
                }
            };
            now["position"] = json!(place);
        } else {
            let shot = joint.shot();
            now["event"] = if type_of(entry) == "change" {
                let from = From {
                    before: &before,
                    after: Some(&own_after),
                    there: &shot,
                };
                renamed_change(&entry["event"], &from, &mut lost, &mut moved, "")
            } else {
                renamed(&entry["event"], &before, &shot, &mut lost)
            };
        }

        let joint_before = joint.shot();
        let dropped = match joint.play(&now) {
            Ok(dropped) => dropped,
            Err(Apart::Misfit(_)) => return apart("otherEffect", Some(entry)),
            Err(unported) => return Err(unported),
        };
        added.push(now);
        for one in dropped {
            if !cut.contains(&one)
                && let Some(id) = one.strip_prefix("id ")
            {
                redo_gone.push(id.to_string());
            }
        }
        let joint_after = joint.shot();
        theirs.wrote(&joint_before, &joint_after, text(entry, "id"));
        if moves {
            continue;
        }
        let mut placed: HashSet<String> = if type_of(entry) == "change" {
            let boxes = placed_by(&entry["event"]).into_iter();
            boxes
                .filter_map(|id| own_after.origins.get(&thing_key("object", id, "")).cloned())
                .collect()
        } else {
            HashSet::default()
        };
        for one in moved {
            let origin = |kind: &str, id: &str| own_after.origins.get(&thing_key(kind, id, ""));
            if let (Some(on), Some(of)) = (origin("view", &one.view), origin("object", &one.object))
            {
                placed.remove(of);
                elsewhere.insert((on.clone(), of.clone()), (entry, one.wanted));
            }
        }
        let misfit = misfit_of(
            &Change {
                before: &before,
                after: &own_after,
            },
            &Change {
                before: &joint_before,
                after: &joint_after,
            },
            &Known {
                lost: &lost,
                placed: &placed,
                theirs: &theirs,
            },
        );
        if let Some(misfit) = misfit {
            let mut said = named(entry);
            said.extend(misfit);
            return Err(Apart::Misfit(said));
        }
    }
    if let Some(over) = run {
        over.ended(&own.applied())?;
    }

    let (mine, now) = (own.shot(), joint.shot());
    let landings = elsewhere.iter();
    let landed: Vec<Value> = landings
        .filter_map(|((view, object), (entry, wanted))| {
            landing((view, object), entry, *wanted, &mine, &now)
        })
        .collect();
    let lacks = first.iter().any(|entry| !has_too.contains(&key_of(entry)));
    let writes = !added.is_empty();
    let mut entries = first.to_vec();
    entries.append(&mut added);
    let mut together = json!({
        "fits": true,
        "entries": entries,
        "write": { "first": writes, "second": lacks },
        "overwritten": theirs.told(&end, &now),
        "landed": landed,
        "redoGone": redo_gone,
    });
    if !writes && !lacks {
        together["same"] = json!(alike(&mine, &now));
    }
    Ok(together)
}

/// `landing`: what is to be told of a card that went elsewhere: nothing where its own side did not
/// leave it at that place, or it is there after all.
fn landing(
    (view, object): (&str, &str),
    entry: &Value,
    wanted: Point,
    own: &Shot,
    joint: &Shot,
) -> Option<Value> {
    let at = |shot: &Shot| {
        let on = shot.id_of("view", view)?.to_string();
        let id = shot.id_of("object", object)?.to_string();
        let place = *shot
            .ws
            .views
            .iter()
            .find(|v| v.id == on)?
            .positions
            .get(&id)?;
        Some((place, on, id))
    };
    let ((mine, _, _), (now, on, id)) = (at(own)?, at(joint)?);
    if mine != wanted || now == wanted {
        return None;
    }
    let card = Fact {
        about: Here {
            kind: "object",
            id,
            within: String::new(),
        },
        field: String::new(),
        value: String::new(),
        raw: None,
        view: Some(on),
        names: Vec::new(),
    };
    let mut told = json!({ "thing": thing_of(&card, joint), "wanted": wanted, "place": now });
    if let Some(id) = text(entry, "id") {
        told["entry"] = json!(id);
    }
    Some(told)
}

/// `heldAlike`: whether a change or a comment both have says the same on both sides, each with the ids
/// and the places of its own workspace.
fn held_alike(entry: &Value, before: &Shot, there: &Played) -> bool {
    let mut now = entry.clone();
    now["event"] = match type_of(entry) {
        "change" => {
            let from = From {
                before,
                after: None,
                there: &there.before,
            };
            let event = &entry["event"];
            let event = renamed_change(event, &from, &mut Vec::new(), &mut Vec::new(), "");
            now["event"] = without_places(&event);
            let mut held = there.entry.clone();
            held["event"] = without_places(&held["event"]);
            return same_entry(&now, &held);
        }
        "comment" => renamed(&entry["event"], before, &there.before, &mut Vec::new()),
        _ => return false,
    };
    same_entry(&now, there.entry)
}

/// The workspace a change was made in, the one after it where its places are to be free ones, and the
/// one it comes to.
struct From<'a> {
    before: &'a Shot,
    after: Option<&'a Shot>,
    there: &'a Shot,
}

/// `renamedChange`: a change with its ids said as those of another workspace, and its places as the
/// free ones there; of several in one, each may name what those before it made.
fn renamed_change(
    event: &Value,
    from: &From,
    lost: &mut Vec<String>,
    moved: &mut Vec<Moved>,
    maker: &str,
) -> Value {
    let From {
        before,
        after,
        there,
    } = *from;
    let several = (text(event, "type") == Some("changesApplied"))
        .then(|| event.get("events").and_then(Value::as_array))
        .flatten();
    let Some(events) = several else {
        let now = renamed(event, before, there, lost);
        let Some(after) = after else { return now };
        let sides = Sides {
            own: &before.ws,
            done: &after.ws,
            there: &there.ws,
        };
        return landed(event, now, sides, moved);
    };
    let (mut own, mut other): (Option<Shot>, Option<Shot>) = (None, None);
    let mut all = Vec::with_capacity(events.len());
    for (i, one) in events.iter().enumerate() {
        let maker = format!("{maker}{i}.");
        let mine = own.as_ref().unwrap_or(before);
        let theirs = other.as_ref().unwrap_or(there);
        let done = changed(mine, one, &maker);
        let from = From {
            before: mine,
            after: after.map(|_| done.as_ref().unwrap_or(mine)),
            there: theirs,
        };
        let now = renamed_change(one, &from, lost, moved, &maker);
        let then = changed(theirs, &now, &maker);
        own = done.or(own);
        other = then.or(other);
        all.push(now);
    }
    let mut event = event.clone();
    event["events"] = Value::Array(all);
    event
}

/// A workspace after one change of several; none where that does nothing or cannot be applied.
fn changed(shot: &Shot, event: &Value, maker: &str) -> Option<Shot> {
    let Ok(Cow::Owned(ws)) = apply_event(&shot.ws, event) else {
        return None;
    };
    let json = serde_json::to_value(&ws).expect("a workspace is JSON");
    let maker = format!("within {maker}");
    let origins = origins_after(&shot.origins, &json, &shot.threads, &maker);
    Some(Shot::new(ws.into(), json, shot.threads.clone(), origins))
}

/// `alike`: whether two workspaces say the same, their steps, messages and lifelines in the same order.
fn alike(a: &Shot, b: &Shot) -> bool {
    let (one, other) = (a.facts(), b.facts());
    let said = |of: &str, list: &str| list.starts_with(of);
    one.all.len() == other.all.len()
        && one.all.iter().all(|(key, fact)| {
            let there = other.all.get(key);
            there.is_some_and(|there| there.value == fact.value)
        })
        && one.orders.iter().all(|(list, order)| {
            !["steps\n", "fragments\n", "lifelines\n"]
                .iter()
                .any(|of| said(of, list))
                || other.orders.get(list) == Some(order)
        })
}

/// Changes that put another workspace in place of the one there is: nothing in it is what was there.
fn replaces(event: &Value) -> bool {
    match text(event, "type") {
        Some("exampleLoaded" | "checkpointLoaded" | "workspaceBrought") => true,
        Some("changesApplied") => facts::list(event, "events").iter().any(replaces),
        _ => false,
    }
}

/// The entries of a change of the history: a line and the label typed right after are one.
#[derive(Clone)]
struct Step {
    keys: Vec<String>,
    maker: String,
}

/// One side as its log is played: its history, which entries each of its changes comes from, and what
/// made what.
#[derive(Clone)]
struct Side {
    history: History,
    steps: Vec<Step>,
    /// The origins in each state of the history.
    origins: Vec<Rc<Origins>>,
    /// The threads, and their origins: no undo reaches them.
    threads: Rc<Vec<Value>>,
    thread_origins: Rc<Origins>,
    /// The changes that did nothing, and those older than the log keeps.
    idle: HashSet<String>,
    old: HashSet<String>,
    seen: Option<Rc<Shot>>,
}

impl Side {
    fn new() -> Side {
        let mut history = History::empty();
        let json = serde_json::to_value(history.now()).expect("a workspace is JSON");
        let origins = origins_after(&Rc::default(), &json, &[], "");
        Side {
            history,
            steps: Vec::new(),
            origins: vec![origins],
            threads: Rc::default(),
            thread_origins: Rc::default(),
            idle: HashSet::default(),
            old: HashSet::default(),
            seen: None,
        }
    }

    /// What it is now. The same one while nothing changes.
    fn shot(&mut self) -> Rc<Shot> {
        if let Some(seen) = &self.seen {
            return seen.clone();
        }
        let ws = self.history.shared(self.history.cursor());
        let json = serde_json::to_value(&*ws).expect("a workspace is JSON");
        self.look(ws, json)
    }

    fn look(&mut self, ws: std::sync::Arc<crate::model::Workspace>, json: Value) -> Rc<Shot> {
        let origins = &self.origins[self.history.cursor()];
        let origins = if self.thread_origins.is_empty() {
            origins.clone()
        } else {
            let threads = self.thread_origins.iter();
            let all = origins.iter().chain(threads);
            Rc::new(all.map(|(key, one)| (key.clone(), one.clone())).collect())
        };
        let shot = Rc::new(Shot::new(ws, json, self.threads.clone(), origins));
        self.seen = Some(shot.clone());
        shot
    }

    /// The entries whose changes are applied, but for those older than the log keeps.
    fn applied(&self) -> IndexSet<String> {
        let applied = self.steps[..self.history.cursor()].iter();
        applied.flat_map(|step| step.keys.iter().cloned()).collect()
    }

    /// Plays an entry, and gives the entries whose undone changes it dropped.
    fn play(&mut self, entry: &Value) -> Fits<Vec<String>> {
        let unreadable = || apart("unreadable", Some(entry));
        let at = text(entry, "at");
        let event = entry.get("event").unwrap_or(&Value::Null);
        match type_of(entry) {
            "cleared" => {
                *self = Side::new();
                Ok(Vec::new())
            }
            "wentTo" | "restored" => {
                if !entry.get("position").is_some_and(Value::is_number) {
                    return unreadable();
                }
                if self.replay(entry)? {
                    self.seen = None;
                }
                Ok(self.keep(self.history.log().len()))
            }
            "comment" => {
                if at.is_none() || !is_known_comment(event) {
                    return unreadable();
                }
                if self.replay(entry)? {
                    self.threads = Rc::new(self.history.comments().to_vec());
                    let nothing = json!({ "model": {}, "views": [] });
                    self.thread_origins = origins_after(
                        &self.thread_origins,
                        &nothing,
                        &self.threads,
                        &key_of(entry),
                    );
                    self.seen = None;
                }
                Ok(Vec::new())
            }
            "change" => match at {
                Some(at) if is_known_change(event) => self.change(entry, event, at),
                _ => unreadable(),
            },
            _ => unreadable(),
        }
    }

    fn replay(&mut self, entry: &Value) -> Fits<bool> {
        self.history.replay_one(entry).map_err(|why| match why {
            NotApplied::Unported(why) | NotApplied::Odd(why) => Apart::Unported(why),
        })
    }

    fn change(&mut self, entry: &Value, event: &Value, at: &str) -> Fits<Vec<String>> {
        let key = key_of(entry);
        let cursor = self.history.cursor();
        let by = text(entry, "by").filter(|by| *by == AGENT);
        match self.history.record(event, at, by, None) {
            Ok(true) => {}
            Ok(false) => {
                self.idle.insert(key);
                return Ok(Vec::new());
            }
            // A log that is played passes over it (`replay`). Here nobody knows what it was to do.
            Err(NotApplied::Odd(_)) => return apart("unreadable", Some(entry)),
            Err(NotApplied::Unported(why)) => return Err(Apart::Unported(why)),
        }
        // The label typed right after a line was drawn is one change with it (`record`).
        let newest = self.history.log().last().and_then(|last| last.get("event"));
        let joined = text(event, "type") == Some("connectionLabelled")
            && newest.and_then(|newest| text(newest, "type")) == Some("connected");
        let dropped = self.keep(cursor);
        let step = if joined {
            let mut step = self.steps.pop().expect("the line the label is of");
            self.origins.pop();
            step.keys.push(key);
            step
        } else {
            Step {
                keys: vec![key.clone()],
                maker: key,
            }
        };
        let nothing = Rc::default();
        let from = if replaces(event) {
            &nothing
        } else {
            self.origins.last().expect("the state before a change")
        };
        let ws = self.history.shared(self.history.cursor());
        let json = serde_json::to_value(&*ws).expect("a workspace is JSON");
        let origins = origins_after(from, &json, &[], &step.maker);
        self.steps.push(step);
        self.origins.push(origins);
        if self.steps.len() > MAX_LOG {
            self.old.extend(self.steps.remove(0).keys);
            self.origins.remove(0);
        }
        self.look(ws, json);
        Ok(dropped)
    }

    /// Keeps so many changes, and gives the entries of those dropped.
    fn keep(&mut self, count: usize) -> Vec<String> {
        self.origins.truncate(count + 1);
        let dropped = self.steps.drain(count.min(self.steps.len())..);
        dropped.flat_map(|step| step.keys).collect()
    }

    /// `placeOf`: where a run of steps back and forth ends here: after the changes applied when it
    /// began, without those it undid on its own side and with those it did again; or why no place in
    /// this log is that.
    fn place_of(&self, run: &Run, now: &IndexSet<String>) -> Result<usize, &'static str> {
        let undone: IndexSet<&String> = run.own.difference(now).collect();
        let redone: IndexSet<&String> = now.difference(&run.own).collect();
        let here: HashSet<&String> = self.steps.iter().flat_map(|step| &step.keys).collect();
        let known =
            |key: &String| here.contains(key) || self.idle.contains(key) || self.old.contains(key);
        if !redone.iter().all(|key| known(key)) {
            return Err("redoesDropped");
        }
        if undone.iter().any(|key| self.old.contains(*key)) {
            return Err("undoesShared");
        }
        let wanted = |key: &String| {
            redone.contains(key) || (run.joint.contains(key) && !undone.contains(key))
        };
        let whole = self
            .steps
            .iter()
            .take_while(|step| step.keys.iter().all(wanted));
        let place = whole.count();
        if self.steps[place..]
            .iter()
            .any(|step| step.keys.iter().any(wanted))
        {
            return Err("undoesShared");
        }
        Ok(place)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::work::tests::work_of;

    /// A log is mostly changes that make nothing: playing one costs what the change is large, not what
    /// the workspace is. With every thing walked after each, 3,000 entries took 2.4 s in the server.
    #[test]
    fn a_change_that_makes_nothing_walks_no_workspace() {
        const BOXES: usize = 60;
        let entry = |id: String, event: Value| json!({ "id": id, "type": "change", "at": "t", "event": event });
        let add = |name: String| json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": name });
        let cost = |renames: usize| {
            let mut log: Vec<Value> = (0..BOXES)
                .map(|i| entry(format!("s{i}"), add(format!("Box{i}"))))
                .collect();
            log.extend((0..renames).map(|i| {
                let object = format!("Box{}", i % BOXES);
                entry(format!("r{i}"), json!({ "type": "objectRenamed", "object": object, "name": format!("Name {i}") }))
            }));
            let [mut first, mut second] = [log.clone(), log];
            first.push(entry("f".into(), add("Shop".into())));
            second.push(entry("g".into(), add("Bank".into())));
            // What recording the log looks at itself, such as whether a name is taken, comes on top.
            let recorded = work_of(|| {
                let mut history = History::empty();
                for entry in &first {
                    history.replay_one(entry).expect("a change");
                }
            });
            let brought = || assert_eq!(bring_together(&first, &second, None)["fits"], true);
            work_of(brought) - recorded
        };
        let more = cost(240) - cost(40);
        assert!(
            more < 200 * BOXES / 4,
            "{more} things looked at for 200 changes that make none"
        );
    }
}
