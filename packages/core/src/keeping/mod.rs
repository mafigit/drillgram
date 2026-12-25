//! Workspaces kept where there is no server (#120, slice 2): what is asked of one is answered from
//! the client's own database ([`database`], apps/web `lib/browserServer.ts`) or from a folder of
//! files ([`folder`], `lib/folderServer.ts`), in the server's statuses and words. The rules are here:
//! what a log refuses, how a file is counted, names, marks, order, what a file that is no workspace
//! means. Reading and writing are the client's, a step at a time ([`crate::steps`]).
//!
//! [`home`] is what Home makes of the workspaces listed, [`copied`] what goes into a folder that is
//! chosen. docs/agents/core.md ("Workspaces kept without a server") is the protocol.

mod copied;
mod database;
mod file;
mod folder;
mod home;
pub mod time;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::from_text::from_text;
use crate::js;
use crate::steps::{self, Client, Done, Stop};

const MAX_NAME_LENGTH: usize = 200;
/// A new database starts with this workspace, as a new user of the server does.
const FIRST_WORKSPACE: &str = "My workspace";
/// When a workspace made before Home (J132) was made, for all that is known: before any other.
const LONG_AGO: &str = "1970-01-01T00:00:00.000Z";

/// What is asked, as of a server, with what the core cannot know.
#[derive(Deserialize)]
struct Asked {
    #[serde(rename = "in")]
    place: Place,
    method: String,
    path: String,
    body: Option<Value>,
    /// A new id, used or not.
    id: String,
}

/// What the client says as a piece of work begins: its clock, in milliseconds.
#[derive(Deserialize)]
struct Begun {
    now: f64,
}

/// Begins a request's piece of work, which is whole or not at all and one after the other for all
/// who keep their workspaces here; `writes`: whether it may change anything.
async fn begun(client: &Client, writes: bool) -> Done<f64> {
    let step = json!({ "do": "begin", "writes": writes });
    Ok(client.find::<Begun>(step).await?.now)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Place {
    Database,
    Folder,
}

/// What a request asks for, by its method and address.
#[derive(Clone, Copy, PartialEq)]
enum Wanted {
    Session,
    List,
    Create,
    Rename,
    Remove,
    Opened,
    Starred,
    Read,
    Append,
    Clear,
}

/// A request as both places answer it.
struct Request {
    wanted: Wanted,
    /// The workspace it is about; empty where it is about none.
    id: String,
    /// `after` of its query: the entries after this one are asked for.
    after: f64,
    body: Option<Value>,
    new_id: String,
}

fn answer(status: u16, data: Value) -> Value {
    json!({ "do": "answer", "status": status, "data": data })
}

fn refused(status: u16, why: &str) -> Value {
    answer(status, json!({ "error": why }))
}

fn not_there() -> Value {
    refused(404, "There is no such workspace.")
}

const NO_NAME: &str = "A workspace has a name of 1 to 200 characters.";

fn no_name() -> Value {
    refused(400, NO_NAME)
}

fn no_star() -> Value {
    refused(400, "starred is true or false.")
}

fn missed(head: f64) -> Value {
    let error = "The log has entries you have not seen.";
    answer(409, json!({ "error": error, "head": number(head) }))
}

/// A number as JSON writes it: a whole one without a fraction.
fn number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9_007_199_254_740_992.0 {
        json!(n as i64)
    } else {
        json!(n)
    }
}

/// The moment of the request as it is written down.
fn moment(at: f64) -> Done<String> {
    time::iso(at).ok_or_else(|| Stop::Odd("Invalid time value".into()))
}

/// `openedNow`: the time a workspace is opened at: now, and after every other opening. The clock
/// can stand still between two of them; the later is still the later one.
fn opened_now<'a>(others: impl Iterator<Item = &'a Value>, now: f64) -> Done<String> {
    let mut last = now;
    for other in others {
        last = last.max(moment_of(other)? + 1.0);
    }
    moment(last)
}

/// `Date.parse` of what was written down.
fn moment_of(written: &Value) -> Done<f64> {
    written
        .as_str()
        .and_then(time::parse)
        .ok_or_else(|| Stop::Unported(format!("the time {written}")))
}

/// `nameOf`: the name a request gives, without the spaces around it; none where that is no name.
fn name_of(body: &Option<Value>) -> Option<String> {
    let name = js::trim(body.as_ref()?.get("name")?.as_str()?);
    (!name.is_empty() && name.chars().count() <= MAX_NAME_LENGTH).then(|| name.to_string())
}

/// `starOf`: what a star is set to.
fn star_of(body: &Option<Value>) -> Option<bool> {
    body.as_ref()?.get("starred")?.as_bool()
}

/// `idOf`: the id an entry can be told by.
fn id_of(entry: &Value) -> Option<&str> {
    entry.get("id")?.as_str()
}

/// `heldAlready`: how many of the entries the log holds already: sent again, because the answer to
/// them got lost, maybe with more that waited behind them. `held` are the ids of the log's entries
/// right after the one the sender named, all of them or as many as were sent. They must be the
/// first of the entries; then the log holds nothing beyond those it shares with the sender, or
/// holds them all. An entry without an id is never sent again: nobody can tell it is the same.
fn held_already(held: &[Option<&str>], entries: &[Value]) -> usize {
    let same = held.len() <= entries.len()
        && held
            .iter()
            .zip(entries)
            .all(|(id, entry)| id.is_some() && *id == id_of(entry));
    if same { held.len() } else { 0 }
}

/// What an append sends.
struct Sent<'a> {
    after: f64,
    entries: &'a [Value],
}

fn sent(body: &Option<Value>) -> Done<Sent<'_>> {
    let sent = body.as_ref().and_then(|body| {
        Some(Sent {
            after: body.get("after")?.as_f64()?,
            entries: body.get("entries")?.as_array()?,
        })
    });
    sent.ok_or_else(|| Stop::Odd("an append names the entry it comes after and its entries".into()))
}

/// What of an append the log is to take.
enum Taken {
    /// The entries from this one on, after the head; the answer is `head`.
    From { held: usize, head: f64 },
    /// It missed entries: refused.
    Missed,
}

/// The rule of an append, once the ids after `after` are known where the log went on since.
fn taken(sent: &Sent, head: f64, held: Option<&[Option<&str>]>) -> Taken {
    let held = match held {
        Some(ids) => match held_already(ids, sent.entries) {
            // The sender reads what it missed and decides what to do with its own.
            0 => return Taken::Missed,
            held => held,
        },
        None => 0,
    };
    // Sent again: what the log holds is taken, the rest appended, and the answer is as the first
    // time. The sender learns of what came since as ever. With entries sent again, the log holds
    // nothing beyond the ones it has: what is new goes after its head.
    debug_assert!(held > 0 || head == sent.after);
    Taken::From {
        held,
        head: sent.after + sent.entries.len() as f64,
    }
}

/// `after` of an address's query, as `Number` reads it: a number the app writes, or none.
fn after_of(query: &str) -> Done<f64> {
    let after = query
        .split('&')
        .find_map(|part| part.strip_prefix("after="));
    match after {
        None | Some("") => Ok(0.0),
        Some(n) if n.bytes().all(|b| b.is_ascii_digit()) => Ok(n.parse().unwrap_or(f64::NAN)),
        Some(n) => Err(Stop::Unported(format!("the entries after {n}"))),
    }
}

/// What a request is about; none for what only a server has (sign-in, users, members).
fn routed(asked: Asked) -> Done<Option<Request>> {
    let mut parts = asked.path.split('?');
    let route = parts.next().unwrap_or_default();
    let query = parts.next().unwrap_or_default();
    let route: Vec<&str> = route.split('/').skip(1).collect();
    let (wanted, id) = match (asked.method.as_str(), route.as_slice()) {
        ("GET", ["session"]) => (Wanted::Session, ""),
        ("GET", ["workspaces"]) => (Wanted::List, ""),
        ("POST", ["workspaces"]) => (Wanted::Create, ""),
        ("PATCH", ["workspaces", id]) => (Wanted::Rename, *id),
        ("DELETE", ["workspaces", id]) => (Wanted::Remove, *id),
        ("POST", ["workspaces", id, "opened"]) => (Wanted::Opened, *id),
        ("PUT", ["workspaces", id, "starred"]) => (Wanted::Starred, *id),
        ("GET", ["workspaces", id, "log"]) => (Wanted::Read, *id),
        ("POST", ["workspaces", id, "log"]) => (Wanted::Append, *id),
        ("DELETE", ["workspaces", id, "log"]) => (Wanted::Clear, *id),
        _ => return Ok(None),
    };
    Ok(Some(Request {
        wanted,
        id: id.to_string(),
        after: match wanted {
            Wanted::Read => after_of(query)?,
            _ => 0.0,
        },
        body: asked.body,
        new_id: asked.id,
    }))
}

async fn answered(client: Client, asked: Asked) -> Done<Value> {
    let database = matches!(asked.place, Place::Database);
    match routed(asked)? {
        None => Ok(refused(
            404,
            "This app runs without a server: there is nothing here.",
        )),
        // Who is signed in: always somebody, never an admin (there are no users to manage).
        Some(request) if request.wanted == Wanted::Session => Ok(answer(
            200,
            json!({ "user": { "id": "browser", "email": "", "name": "This browser", "role": "user", "disabled": false } }),
        )),
        Some(request) if database => database::answered(&client, request).await,
        Some(request) => folder::answered(&client, request).await,
    }
}

/// `{in, method, path, body?, id}` → the first step, or the answer.
pub fn ask_json(input: &str) -> String {
    match from_text::<Asked>(input) {
        Ok(asked) => steps::begin(|client| answered(client, asked)).to_string(),
        Err(why) => json!({ "error": format!("no request: {why}") }).to_string(),
    }
}

/// What is asked that needs no step.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Rule {
    /// The workspace a new database starts with.
    First { now: f64, id: String },
    /// What an outbox kept in the client's storage holds (`storedOutbox`, lib/outbox.ts).
    Outbox { text: String },
    /// `workspaceFileName`: what the file of a workspace of this name is called.
    FileName { name: String },
    /// `writeWorkspaceFile`: the file of a workspace, written `at`.
    File {
        name: String,
        entries: Vec<Value>,
        at: String,
    },
    /// A workspace's file with entries added to its log, written `at`, everything read kept
    /// (`file::appended`): `{text}`, or `{refused}` or `{unported}` and nothing to write.
    Append {
        text: String,
        entries: Vec<Value>,
        at: String,
    },
    /// A workspace's file under another name, as `append` writes it (`file::renamed`); a name that
    /// is none is refused in the words of a rename that any other place gives.
    Rename {
        text: String,
        name: String,
        at: String,
    },
}

/// `{op, …}` → its answer, or null.
pub fn rule_json(input: &str) -> String {
    let rule = match from_text(input) {
        Ok(rule) => rule,
        Err(why) => return json!({ "error": format!("no rule: {why}") }).to_string(),
    };
    match rule {
        Rule::First { now, id } => match moment(now) {
            Ok(created) => database::first(id, created),
            Err(_) => json!({ "error": "no time" }),
        },
        Rule::Outbox { text } => outbox(&text),
        Rule::FileName { name } => json!(format!("{}{}", file::stem(&name), file::SUFFIX)),
        Rule::File { name, entries, at } => json!(file::written(&name, &entries, json!(at))),
        Rule::Append { text, entries, at } => rewritten(file::appended(&text, &entries, json!(at))),
        Rule::Rename { text, name, at } => match name_of(&Some(json!({ "name": name }))) {
            Some(name) => rewritten(file::renamed(&text, &name, json!(at))),
            None => json!({ "refused": NO_NAME }),
        },
    }
    .to_string()
}

fn rewritten(file: Result<String, crate::workspace_file::Unread>) -> Value {
    match file {
        Ok(text) => json!({ "text": text }),
        Err(crate::workspace_file::Unread::Refused(words)) => json!({ "refused": words }),
        Err(crate::workspace_file::Unread::Unported(why)) => json!({ "unported": why }),
    }
}

/// What was written as an outbox, null for anything else: then nothing waits.
fn outbox(text: &str) -> Value {
    let kept: Option<Map<String, Value>> = from_text(text).ok();
    let kept = kept.filter(|kept| {
        kept.get("after").is_some_and(Value::is_number)
            && kept.get("entries").is_some_and(Value::is_array)
    });
    match kept {
        Some(mut kept) => {
            json!({ "after": kept.remove("after"), "entries": kept.remove("entries") })
        }
        None => Value::Null,
    }
}

pub use copied::copy_json;
pub use home::home_json;
