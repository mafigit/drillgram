//! Two logs of one workspace that went apart, brought together, with what does not fit left out and
//! told: `bringTogether` of the model (diagram/bringTogether.ts), which says the rule, what the caller
//! hands in and what it does with the answer. A pure function of the two: no git, no network.
//!
//! [`facts`] is what a workspace says, of things known by the entry that made them; [`ids`] where an
//! event names things by their ids; [`places`] where a card goes whose place is taken by now;
//! [`effect`] whether an entry does the same on both sides. [`file`] is the file a log is kept in where
//! others write it too, [`notice`] what a person is told of it all.

mod effect;
mod facts;
mod file;
mod ids;
mod notice;
mod places;

use std::borrow::Cow;
use std::rc::Rc;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::event::NotApplied;
use crate::events::apply_event;
use crate::from_text::from_text;
use crate::history::{AGENT, History, MAX_LOG};
use crate::model::{Point, Workspace};
use crate::quick::{HashMap, HashSet, IndexMap, IndexSet};
use crate::workspace_file::is_left_out;
use effect::{Change, Known, Missing, Overwriting, key_of_thing, misfit_of};
use facts::{
    Fact, Here, Origins, Shot, canonical, key_of as thing_key, origins_after, same_things, text,
    thing_of,
};
pub use file::log_file_json;
// For what a folder keeps (keeping/).
#[cfg(feature = "full")]
pub(crate) use file::{read_log_file, write_log_file};
use ids::{is_known_change, is_known_comment, placed_by, renamed};
pub use notice::brought_notice_json;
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
        "leftOut": [],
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
    // Each entry as it was, too: one that says something else since under the same id would be gone
    // without a word.
    let was: HashMap<String, &Value> = synced.iter().map(|one| (key_of(one), one)).collect();
    let unchanged = |(entries, keys): (&[Value], &Keys)| {
        let same = |one: &Value| was.get(&key_of(one)).is_some_and(|it| same_entry(one, it));
        keys.len() == was.len() && entries.iter().all(same)
    };
    if one && unchanged(second) {
        return taken(first.0, (false, true), "first");
    }
    if other && unchanged(first) {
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

/// Why an entry is left out, as it is told; `about`: the fact that differs, where it is one.
struct Why {
    told: Map<String, Value>,
    about: Option<String>,
}

impl Why {
    fn of(reason: &str) -> Why {
        let mut told = Map::new();
        told.insert("reason".into(), json!(reason));
        Why { told, about: None }
    }
}

/// The log of both as it is made, and as it was some entries ago (`before`, without `since`): to take
/// an entry back is to go on from there. A copy for every entry would be the whole log each time.
struct Joint {
    now: Side,
    before: Side,
    since: Vec<Value>,
}

impl Joint {
    /// The entry played last does not count: as it was at this moment.
    fn take_back(&mut self, shot: &Rc<Shot>) -> Fits<()> {
        for entry in self.since.drain(..) {
            self.before.play(&entry)?;
        }
        // The very same moment: what is known of it is, and its threads are those of the shots before.
        self.before.threads = shot.threads.clone();
        self.before.seen = Some(shot.clone());
        self.now = self.before.clone();
        Ok(())
    }

    /// An entry that is not here: steps back and forth pass over it.
    fn forget(&mut self, key: &str) {
        self.now.idle.insert(key.to_string());
        self.before.idle.insert(key.to_string());
    }
}

/// What comes after the first side's log, and what of the second is not in it.
struct Rest {
    joint: Joint,
    added: Vec<Value>,
    left_out: Vec<Map<String, Value>>,
    missing: Missing,
    /// What was left out before: it does not come in again.
    gone: Keys,
    /// The entries of the second side that are not in the log of both, those left out before too.
    without: Keys,
}

impl Rest {
    /// `leave`: leaves an entry out, which its own side made between these two moments; `joint` is as
    /// if it had never been.
    fn leave(&mut self, entry: &Value, before: &Shot, after: &Shot, why: Why) -> Fits<()> {
        let mut said = named(entry);
        // Without an id nothing can say that it was left out.
        let Some(id) = text(entry, "id") else {
            said.extend(why.told);
            return Err(Apart::Misfit(said));
        };
        let reason = why.told["reason"].as_str().unwrap_or_default();
        let needs = why
            .about
            .and_then(|about| self.missing.needed(reason, &about).cloned());
        let key = key_of(entry);
        self.joint.forget(&key);
        self.missing.left(before, after, id);
        let told_before = self.gone.contains(&key);
        self.without.insert(key);
        if told_before {
            return Ok(());
        }
        said.extend(why.told);
        if let Some(needs) = needs {
            said.insert("needs".into(), json!(needs));
        }
        self.left_out.push(said);
        let mark = json!({ "id": format!("left {id}"), "type": "leftOut", "entry": id });
        self.added.push(mark);
        Ok(())
    }

    /// `ended`: what was wrong with a row of steps, now that it is over.
    fn ended(&mut self, run: Option<Run>, own: &mut Side) -> Fits<()> {
        let Some(run) = run else { return Ok(()) };
        // Those from the first wrong one on went nowhere in `joint`: a mark in the place of each.
        if let Some((from, reason)) = run.wrong {
            let same = |entry: &Value| entry.get("id") == from.get("id");
            let at = self.added.iter().position(same);
            let steps = self.added.split_off(at.unwrap_or(self.added.len()));
            let shot = own.shot();
            for step in steps {
                if is_left_out(&step) {
                    self.added.push(step);
                } else {
                    self.leave(&step, &shot, &shot, Why::of(reason))?;
                }
            }
        }
        let Some((entry, there)) = run.held else {
            return Ok(());
        };
        // `steppedAlike`: their places are each log's own, what they undid and did again is what
        // counts, but for what is not there.
        let now = own.applied();
        let undone = run.own.difference(&now).all(|key| !there.contains(key));
        let redone = now
            .difference(&run.own)
            .all(|key| there.contains(key) || self.without.contains(key));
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
    let gone: Keys = first
        .iter()
        .filter(|entry| is_left_out(entry))
        .filter_map(|entry| text(entry, "entry").map(|id| format!("id {id}")))
        .collect();
    let comes_again = |entry: &Value| gone.contains(&key_of(entry));
    if shared == first.len() && !second[shared..].iter().any(comes_again) {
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

    let mut rest = Rest {
        joint: Joint {
            before: joint.clone(),
            now: joint,
            since: Vec::new(),
        },
        added: Vec::new(),
        left_out: Vec::new(),
        missing: Missing::default(),
        gone,
        without: Keys::default(),
    };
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
        if is_left_out(entry) {
            own.play(entry)?;
            match there {
                Some(there) if !same_entry(entry, there.entry) => {
                    return apart("otherContent", Some(entry));
                }
                Some(_) => {}
                None => rest.added.push(entry.clone()),
            }
            continue;
        }
        let moves = is_move(entry);
        // A row ends with another entry, and where what the first has of it already ends.
        let held = run.as_ref().is_some_and(|run| run.held.is_some());
        if !moves || (held && there.is_none()) {
            rest.ended(run.take(), &mut own)?;
        }
        let before = own.shot();
        if moves && run.is_none() {
            run = Some(Run {
                own: own.applied(),
                joint: rest.joint.now.applied(),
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
        let own_after = own.shot();
        if rest.gone.contains(&key) {
            rest.ended(run.take(), &mut own)?;
            rest.leave(entry, &before, &own_after, Why::of("otherEffect"))?;
            continue;
        }
        let mut lost = Vec::new();
        let mut moved: Vec<Moved> = Vec::new();
        let mut now = entry.clone();
        let joint_before = rest.joint.now.shot();
        if let Some(steps) = &mut run {
            let place = match rest.joint.now.place_of(steps, &own.applied()) {
                Ok(place) => {
                    steps.wrong = None;
                    place
                }
                Err(reason) if type_of(entry) == "restored" => {
                    let reason = steps.wrong.map_or(reason, |(_, first)| first);
                    rest.ended(run.take(), &mut own)?;
                    rest.leave(entry, &before, &own_after, Why::of(reason))?;
                    continue;
                }
                Err(reason) => {
                    steps.wrong.get_or_insert((entry, reason));
                    rest.joint.now.history.cursor()
                }
            };
            now["position"] = json!(place);
        } else {
            now["event"] = if type_of(entry) == "change" {
                let from = From {
                    before: &before,
                    after: Some(&own_after),
                    there: &joint_before,
                };
                renamed_change(&entry["event"], &from, &mut lost, &mut moved, "")
            } else {
                renamed(&entry["event"], &before, &joint_before, &mut lost)
            };
        }

        let dropped = match rest.joint.now.play(&now) {
            Ok(dropped) => dropped,
            Err(Apart::Misfit(_)) => {
                rest.joint.take_back(&joint_before)?;
                let mut why = Why::of("otherEffect");
                why.about = lost.first().map(|origin| key_of_thing(origin));
                rest.leave(entry, &before, &own_after, why)?;
                continue;
            }
            Err(unported) => return Err(unported),
        };
        let joint_after = rest.joint.now.shot();
        let mut placed: HashSet<String> = if type_of(entry) == "change" {
            let boxes = placed_by(&entry["event"]).into_iter();
            boxes
                .filter_map(|id| own_after.origins.get(&thing_key("object", id, "")).cloned())
                .collect()
        } else {
            HashSet::default()
        };
        let mut elsewhere_here = Vec::new();
        for one in moved {
            let origin = |kind: &str, id: &str| own_after.origins.get(&thing_key(kind, id, ""));
            if let (Some(on), Some(of)) = (origin("view", &one.view), origin("object", &one.object))
            {
                placed.remove(of);
                elsewhere_here.push(((on.clone(), of.clone()), (entry, one.wanted)));
            }
        }
        let own_change = Change {
            before: &before,
            after: &own_after,
        };
        let joint_change = Change {
            before: &joint_before,
            after: &joint_after,
        };
        let known = Known {
            lost: &lost,
            placed: &placed,
            theirs: &theirs,
        };
        if !moves && let Some(misfit) = misfit_of(&own_change, &joint_change, &known) {
            rest.joint.take_back(&joint_before)?;
            let why = Why {
                told: misfit.told,
                about: Some(misfit.about),
            };
            rest.leave(entry, &before, &own_after, why)?;
            continue;
        }
        rest.joint.since.push(now.clone());
        rest.added.push(now);
        for one in dropped {
            if !cut.contains(&one)
                && let Some(id) = one.strip_prefix("id ")
            {
                redo_gone.push(id.to_string());
            }
        }
        theirs.wrote(&joint_before, &joint_after, text(entry, "id"));
        elsewhere.extend(elsewhere_here);
    }
    rest.ended(run, &mut own)?;

    let Rest {
        mut joint,
        mut added,
        mut left_out,
        without,
        ..
    } = rest;
    let in_effect = own.applied();
    let changes: HashSet<&str> = second
        .iter()
        .filter(|entry| type_of(entry) == "change")
        .filter_map(|entry| text(entry, "id"))
        .collect();
    for one in &mut left_out {
        let id = one["entry"].as_str().unwrap_or_default();
        let key = format!("id {id}");
        if changes.contains(id) && !in_effect.contains(&key) && !own.old.contains(&key) {
            one.insert("noEffect".into(), json!(true));
        }
    }
    let (mine, now) = (own.shot(), joint.now.shot());
    let landings = elsewhere.iter();
    let landed: Vec<Value> = landings
        .filter_map(|((view, object), (entry, wanted))| {
            landing((view, object), entry, *wanted, &mine, &now)
        })
        .collect();
    let lacks = !without.is_empty() || first.iter().any(|entry| !has_too.contains(&key_of(entry)));
    let writes = !added.is_empty();
    let mut entries = first.to_vec();
    entries.append(&mut added);
    let mut together = json!({
        "fits": true,
        "entries": entries,
        "write": { "first": writes, "second": lacks },
        "leftOut": left_out,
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
    let maker = format!("within {maker}");
    let origins = origins_after(&shot.origins, &ws, &shot.threads, &maker);
    Some(Shot::new(ws.into(), shot.threads.clone(), origins))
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
    /// The changes that did nothing or are not here, and those older than the log keeps.
    idle: HashSet<String>,
    old: HashSet<String>,
    seen: Option<Rc<Shot>>,
}

impl Side {
    fn new() -> Side {
        let mut history = History::empty();
        let origins = origins_after(&Rc::default(), history.now(), &[], "");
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
        let origins = &self.origins[self.history.cursor()];
        let origins = if self.thread_origins.is_empty() {
            origins.clone()
        } else {
            let threads = self.thread_origins.iter();
            let all = origins.iter().chain(threads);
            Rc::new(all.map(|(key, one)| (key.clone(), one.clone())).collect())
        };
        let shot = Rc::new(Shot::new(ws, self.threads.clone(), origins));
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
            "leftOut" if text(entry, "entry").is_some() => Ok(Vec::new()),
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
                    let mut nothing = Workspace::empty();
                    nothing.views.clear();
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
        let was = self.history.shared(cursor);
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
        // The label's line is made again: `was` has it, and the origins gone on from do not.
        let origins = if !joined && !replaces(event) && same_things(&was, &ws) {
            from.clone()
        } else {
            origins_after(from, &ws, &[], &step.maker)
        };
        self.steps.push(step);
        self.origins.push(origins);
        if self.steps.len() > MAX_LOG {
            self.old.extend(self.steps.remove(0).keys);
            self.origins.remove(0);
        }
        self.seen = None;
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
