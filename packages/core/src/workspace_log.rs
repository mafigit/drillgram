//! The client of a workspace's change log (#120): `WorkspaceLog` of apps/web (lib/workspaceLog.ts)
//! as a state machine. The server's log is the truth, and the editor works on a history made from
//! it: a change shows at once and is then written, in order, one request at a time; what is not
//! written yet waits in the outbox; what others say directly shows until the server has its word.
//!
//! It does nothing itself: no request, no clock, no id of its own making. An input ([`Input`])
//! gives what the client is to do, in order ([`Output`]); requests and waits are numbered, and
//! their answers are inputs that name the number. docs/agents/core.md ("The log of a workspace")
//! is the protocol.
//!
//! Where the reference waits for a promise of its own (`await this.reload()`), other code of the
//! page may run before it goes on, and give an input. There the machine stops too, and says so
//! ([`Output::GoOn`]): it goes on when it is told ([`Input::GoOn`]).

use std::borrow::Cow;
use std::cell::RefCell;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::boxes::open_view;
use crate::event::{Applied, NotApplied};
use crate::events::apply_event;
use crate::from_text::from_text;
use crate::history::{History, MAX_LOG};
use crate::js;
use crate::model::Workspace;
use crate::quick::HashSet;
use crate::weight::{Limits, weight_of, weight_of_all};
use crate::without_change::without_change;
use crate::workspace_change::{Kept, json, nothing, shown, splice};

/// `MAX_BATCH`: the server takes this many entries in one request.
const MAX_BATCH: usize = 500;
/// `THEIRS_WAIT`: how long a change waits for the server's word on changes of others it was made after (J134).
const THEIRS_WAIT: u64 = 1500;

/// An entry as the server gives it, with its number in the log.
#[derive(Clone, Debug, Deserialize)]
struct ServerEntry {
    seq: u64,
    entry: Value,
}

/// What a client gives a log.
#[derive(Debug)]
enum Input {
    /// A change (`dispatch`); `confirm`: the client is told whether its entry reached the log (`dispatchSaved`).
    Change {
        event: Value,
        at: String,
        id: String,
        by: Option<String>,
        confirm: bool,
    },
    Comment {
        event: Value,
        at: String,
        id: String,
    },
    /// `goTo`, `goToSaved`.
    Move {
        position: f64,
        id: String,
        confirm: bool,
    },
    Restore {
        id: String,
    },
    /// A history from elsewhere, brought into this workspace, which is empty.
    Bring {
        base: Value,
        log: Vec<Value>,
        cursor: usize,
        now: String,
        ids: Vec<String>,
    },
    Pull,
    Clear,
    /// What the log kept, as the server passed it on.
    Received {
        head: u64,
        entries: Vec<ServerEntry>,
    },
    /// Changes of another browser, which came from it directly.
    Tentative {
        after: u64,
        entries: Vec<Value>,
    },
    /// The answers to requests.
    Read {
        request: u64,
        head: u64,
        entries: Vec<ServerEntry>,
    },
    Appended {
        request: u64,
        ok: bool,
        head: u64,
    },
    Cleared {
        request: u64,
        head: u64,
    },
    /// A request that failed: refused with a status, or not answered.
    Failed {
        request: u64,
        status: Option<f64>,
        sign_in_ended: bool,
    },
    Waited {
        wait: u64,
    },
    GoOn,
}

/// An input as it is written, `do` says which: all fields any of them has. Read so, and not by
/// serde's own tagged enum, which keeps the whole input in a form of its own first: with that of
/// `histories.rs`, it was 93 kB of the small build.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Written {
    r#do: String,
    #[serde(default, deserialize_with = "js::given")]
    event: Option<Value>,
    at: Option<String>,
    id: Option<String>,
    by: Option<String>,
    #[serde(default)]
    confirm: bool,
    position: Option<f64>,
    #[serde(default, deserialize_with = "js::given")]
    base: Option<Value>,
    log: Option<Vec<Value>>,
    cursor: Option<usize>,
    now: Option<String>,
    ids: Option<Vec<String>>,
    head: Option<u64>,
    after: Option<u64>,
    entries: Option<Vec<Value>>,
    request: Option<u64>,
    ok: Option<bool>,
    status: Option<f64>,
    #[serde(default)]
    sign_in_ended: bool,
    wait: Option<u64>,
}

impl Written {
    /// The input, or what is missing of it.
    fn input(self) -> Result<Input, String> {
        let need = js::missing;
        Ok(match self.r#do.as_str() {
            "change" => Input::Change {
                event: self.event.ok_or_else(need("event"))?,
                at: self.at.ok_or_else(need("at"))?,
                id: self.id.ok_or_else(need("id"))?,
                by: self.by,
                confirm: self.confirm,
            },
            "comment" => Input::Comment {
                event: self.event.ok_or_else(need("event"))?,
                at: self.at.ok_or_else(need("at"))?,
                id: self.id.ok_or_else(need("id"))?,
            },
            "move" => Input::Move {
                position: self.position.ok_or_else(need("position"))?,
                id: self.id.ok_or_else(need("id"))?,
                confirm: self.confirm,
            },
            "restore" => Input::Restore {
                id: self.id.ok_or_else(need("id"))?,
            },
            "bring" => Input::Bring {
                base: self.base.ok_or_else(need("base"))?,
                log: self.log.ok_or_else(need("log"))?,
                cursor: self.cursor.ok_or_else(need("cursor"))?,
                now: self.now.ok_or_else(need("now"))?,
                ids: self.ids.ok_or_else(need("ids"))?,
            },
            "pull" => Input::Pull,
            "clear" => Input::Clear,
            "received" => Input::Received {
                head: self.head.ok_or_else(need("head"))?,
                entries: numbered(self.entries.ok_or_else(need("entries"))?)?,
            },
            "tentative" => Input::Tentative {
                after: self.after.ok_or_else(need("after"))?,
                entries: self.entries.ok_or_else(need("entries"))?,
            },
            "read" => Input::Read {
                request: self.request.ok_or_else(need("request"))?,
                head: self.head.ok_or_else(need("head"))?,
                entries: numbered(self.entries.ok_or_else(need("entries"))?)?,
            },
            "appended" => Input::Appended {
                request: self.request.ok_or_else(need("request"))?,
                ok: self.ok.ok_or_else(need("ok"))?,
                head: self.head.ok_or_else(need("head"))?,
            },
            "cleared" => Input::Cleared {
                request: self.request.ok_or_else(need("request"))?,
                head: self.head.ok_or_else(need("head"))?,
            },
            "failed" => Input::Failed {
                request: self.request.ok_or_else(need("request"))?,
                status: self.status,
                sign_in_ended: self.sign_in_ended,
            },
            "waited" => Input::Waited {
                wait: self.wait.ok_or_else(need("wait"))?,
            },
            "goOn" => Input::GoOn,
            other => return Err(format!("unknown input `{other}`")),
        })
    }
}

/// The server's entries with their numbers.
fn numbered(entries: Vec<Value>) -> Result<Vec<ServerEntry>, String> {
    let read = |mut one: Value| {
        let entry = one
            .get_mut("entry")
            .ok_or_else(js::missing("entry"))?
            .take();
        let seq = one.get("seq").and_then(Value::as_u64);
        Ok(ServerEntry {
            seq: seq.ok_or_else(js::missing("seq"))?,
            entry,
        })
    };
    entries.into_iter().map(read).collect()
}

/// What the user is to be told.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Problem {
    Offline,
    SignInEnded,
    Online,
    Conflict,
    SignedOut,
    ReadOnly,
    Gone,
    /// A change weighs more than one may, and was not made (J197).
    TooLarge,
    /// The server does not take a change for its size: it was taken back, what came after it stays.
    TakenBack,
    /// The same, and some of what came after it needed it, and went too.
    TakenBackWithMore,
}

/// What the client is to do.
#[derive(Debug, Serialize)]
#[serde(tag = "do", rename_all = "camelCase")]
enum Output {
    /// The outbox holds the first `keep` of the entries saved last, then `put`.
    Save {
        after: u64,
        keep: usize,
        put: Vec<Value>,
    },
    Show(Map<String, Value>),
    Append {
        request: u64,
        after: u64,
        entries: Vec<Value>,
    },
    Read {
        request: u64,
        after: u64,
    },
    Clear {
        request: u64,
    },
    Wait {
        wait: u64,
        milliseconds: u64,
    },
    Tell {
        problem: Problem,
    },
    Saved {
        id: String,
    },
    Declined {
        id: String,
    },
    Settled,
    Pulled,
    GoOn {
        turns: u8,
    },
    Unported {
        why: String,
    },
}

/// How a request failed.
#[derive(Clone, Copy, Debug)]
struct Failure {
    request: u64,
    status: Option<f64>,
    sign_in_ended: bool,
}

/// Where the writing is (`flush`): what it waits for.
#[derive(Debug)]
enum Writing {
    Idle,
    /// The answer to a clear: written before that, the clear could take it.
    Cleared,
    /// The server's word on the changes of others shown, or the end of the wait.
    Theirs {
        wait: u64,
    },
    /// `lookAhead`: what the log holds already of the changes of others shown.
    LookAhead {
        request: u64,
    },
    Append {
        request: u64,
        batch: Vec<Value>,
    },
    /// `catchUp`: what the log holds that this browser has not seen.
    CatchUp {
        request: u64,
    },
    /// `reload`, and what is told once it is done.
    Reload {
        request: u64,
        then: Problem,
    },
    /// Before a request is tried again.
    Backoff {
        wait: u64,
    },
    /// The client goes on with it once what waits in its page has run.
    Between(Next),
}

/// What comes when the client goes on.
#[derive(Clone, Copy, Debug)]
enum Next {
    /// The wait for the word on theirs is over.
    AfterTheirs,
    /// The look ahead is over.
    Looked,
    /// What is told once the log was read anew: a client closes such words when the workspace changes.
    Tell(Problem),
    /// The next batch, when something waits.
    Turn,
    /// A request of the writing failed.
    Failed(Failure),
    /// The read that was to take a refused change back failed.
    NotTakenBack(Failure),
}

/// Changes of others that came directly, with the entry they were written after.
struct Theirs {
    after: u64,
    entries: Vec<Value>,
}

pub struct Log {
    who: Option<String>,
    /// The number of the newest entry the server is known to have.
    head: u64,
    /// Entries the server does not have yet, in order.
    pending: Vec<Value>,
    /// How many of the first of `pending` are as they were saved last.
    saved: usize,
    /// What the editor shows.
    history: History,
    /// How often `history` became another one: who follows it (`lend`) sees by this that it did.
    turn: u64,
    /// `history` without what is not written yet: the server's log as far as it is known.
    base: History,
    theirs: Vec<Theirs>,
    /// No more writing: the session is over or the workspace is gone.
    stopped: bool,
    /// The server said it has entries up to this one, while a change was on its way.
    behind: u64,
    /// Entries whose maker waits to hear of them, in order.
    confirm: Vec<String>,
    writing: Writing,
    /// What was sent last: the log may hold it, though the answer got lost.
    sent: HashSet<Option<String>>,
    /// `head` when the writing began to ask: an answer counts while it is that still (`late`).
    asked_at: u64,
    /// Requests that failed one after the other: the user was told, and is told when one is answered.
    failures: u32,
    /// What the user was told keeps this from writing, until a request is answered.
    kept: Option<Problem>,
    /// The read of a `pull` on its way, and the entry it was asked after.
    looking: Option<(u64, u64)>,
    /// Told to look again meanwhile.
    look_again: bool,
    /// Requests to clear on their way, each with the entries that waited then: they go with the log.
    clears: Vec<(u64, HashSet<Option<String>>)>,
    /// The number of the last request or wait.
    number: u64,
    limits: Limits,
    /// The most that is sent in one request: less once a request was refused for its size.
    room: usize,
    outputs: Vec<Output>,
}

/// The id of an entry, as a set of the reference tells it from others: text by its text, none by
/// being absent, anything else by its JSON.
fn id_of(entry: &Value) -> Option<String> {
    match entry.get("id") {
        None => None,
        Some(Value::String(id)) => Some(id.clone()),
        Some(other) => Some(format!("\0{other}")),
    }
}

fn ids_of<'a>(entries: impl IntoIterator<Item = &'a Value>) -> HashSet<Option<String>> {
    entries.into_iter().map(id_of).collect()
}

fn entries_of(kept: Vec<ServerEntry>) -> Vec<Value> {
    kept.into_iter().map(|kept| kept.entry).collect()
}

impl Log {
    /// `WorkspaceLog.open`, the server's log and the outbox read: what a reload left unwritten is
    /// taken up. With the history to show.
    fn open(opening: Opening) -> Applied<(Log, Map<String, Value>)> {
        let Opening {
            who,
            head,
            entries,
            waiting,
            limits,
        } = opening;
        let limits = Limits::read(limits.as_ref());
        let mut log = Log {
            who,
            head: 0,
            pending: Vec::new(),
            saved: 0,
            history: History::empty(),
            turn: 0,
            base: History::empty(),
            theirs: Vec::new(),
            stopped: false,
            behind: 0,
            confirm: Vec::new(),
            writing: Writing::Idle,
            sent: HashSet::default(),
            asked_at: 0,
            failures: 0,
            kept: None,
            looking: None,
            look_again: false,
            clears: Vec::new(),
            number: 0,
            limits,
            room: limits.largest,
            outputs: Vec::new(),
        };
        log.begin(head, entries, waiting)?;
        let first = shown(&nothing(), Kept::NOTHING, true, &log.history);
        Ok((log, first))
    }

    /// What the server's log has, and then what the outbox held. A log that takes over another
    /// one's place is given the entries in stretches (`fill_json`), and with the last of them what
    /// waited: all entries after the one that was written after are to be among these.
    fn begin(
        &mut self,
        head: u64,
        entries: Vec<ServerEntry>,
        waiting: Option<Waiting>,
    ) -> Applied<()> {
        let (seqs, entries): (Vec<u64>, Vec<Value>) =
            entries.into_iter().map(|k| (k.seq, k.entry)).unzip();
        self.base.replay(&entries)?;
        self.history = self.base.clone();
        self.turn += 1;
        self.head = head;
        self.asked_at = head;
        if let Some(left) = waiting {
            let mine = ids_of(&left.entries);
            let since: Vec<Option<String>> = seqs
                .iter()
                .zip(&entries)
                .filter(|(seq, _)| **seq > left.after)
                .map(|(_, entry)| id_of(entry))
                .collect();
            if since.iter().any(|id| !mine.contains(id)) {
                // Somebody else went on from where these entries began: they do not fit any more.
                self.keep();
                self.tell(Problem::Conflict);
            } else {
                let arrived: HashSet<Option<String>> = since.into_iter().collect();
                self.pending = left.entries;
                self.pending
                    .retain(|entry| !arrived.contains(&id_of(entry)));
                self.history.replay(&self.pending)?;
                self.keep();
                self.flush();
            }
        }
        Ok(())
    }

    /// An input. `Err`: a change that is not made, and nothing changed.
    fn give(&mut self, input: Input) -> Applied<()> {
        let taken = match input {
            Input::Change {
                event,
                at,
                id,
                by,
                confirm,
            } => {
                if weight_of(&event) <= self.limits.largest {
                    return self.change(&event, &at, id, by.as_deref(), confirm);
                }
                return self.too_heavy(&event, &at, id, by.as_deref(), confirm);
            }
            Input::Bring {
                base,
                log,
                cursor,
                now,
                ids,
            } => return self.bring(base, &log, cursor, now, ids),
            Input::Comment { event, at, id } => {
                if let Some(entry) = self.history.comment_entry(&event, &at, &id) {
                    let (here, kept) = (self.here(), self.whole());
                    self.took(&here, kept, true, entry);
                }
                Ok(())
            }
            Input::Move {
                position,
                id,
                confirm,
            } => {
                self.go_to(position, id, confirm);
                Ok(())
            }
            Input::Restore { id } => {
                let was = self.here();
                if let Some(entry) = self.history.restore_entry(&id) {
                    let kept = self.whole();
                    self.took(&was, kept, false, entry);
                }
                Ok(())
            }
            Input::Pull => {
                self.pull();
                Ok(())
            }
            Input::Clear => {
                let request = self.next();
                self.clears.push((request, ids_of(&self.pending)));
                self.outputs.push(Output::Clear { request });
                Ok(())
            }
            Input::Received { head, entries } => self.received(head, entries),
            Input::Tentative { after, entries } => self.tentative(after, entries),
            Input::Read {
                request,
                head,
                entries,
            } => self.read(request, head, entries),
            Input::Appended { request, ok, head } => self.appended(request, ok, head),
            Input::Cleared { request, head } => self.cleared(request, head),
            Input::Failed {
                request,
                status,
                sign_in_ended,
            } => self.failed(Failure {
                request,
                status,
                sign_in_ended,
            }),
            Input::Waited { wait } => {
                match self.writing {
                    Writing::Theirs { wait: waited } if waited == wait => {
                        self.between(Next::AfterTheirs, 1);
                    }
                    Writing::Backoff { wait: waited } if waited == wait => {
                        self.between(Next::Turn, 1);
                    }
                    // A wait that does not matter any more: the server's word came first.
                    _ => {}
                }
                Ok(())
            }
            Input::GoOn => {
                self.go_on();
                Ok(())
            }
        };
        if let Err(why) = taken {
            self.give_up(why);
        }
        Ok(())
    }

    /// The workspace shown.
    fn here(&self) -> Arc<Workspace> {
        self.history.shared(self.history.cursor())
    }

    fn next(&mut self) -> u64 {
        self.number += 1;
        self.number
    }

    fn tell(&mut self, problem: Problem) {
        self.outputs.push(Output::Tell { problem });
    }

    // What the user does.

    fn change(
        &mut self,
        event: &Value,
        at: &str,
        id: String,
        by: Option<&str>,
        confirm: bool,
    ) -> Applied<()> {
        let who = self.who.clone();
        if confirm && self.stopped {
            // Refused where it cannot be applied, else declined: nothing is made of it.
            self.history
                .clone()
                .change_entry(event, at, &id, by, who.as_deref())?;
            self.outputs.push(Output::Declined { id });
            return Ok(());
        }
        let cursor = self.history.cursor();
        let was = self.here();
        let Some(entry) = self
            .history
            .change_entry(event, at, &id, by, who.as_deref())?
        else {
            if confirm {
                self.outputs.push(Output::Declined { id });
            }
            return Ok(());
        };
        let type_of = |event: &Value| event.get("type").and_then(Value::as_str).map(str::to_owned);
        let newest = self.history.log().last().expect("a change was logged");
        // A label typed right after drawing a line joins the line's change (`History::record`).
        let joined = type_of(event).as_deref() == Some("connectionLabelled")
            && type_of(&newest["event"]).as_deref() == Some("connected");
        let kept = if joined { cursor - 1 } else { cursor };
        // The oldest change of a full log went into the base.
        let drop = usize::from(kept + 1 > MAX_LOG);
        if confirm {
            self.confirm.push(id);
        }
        let kept = Kept {
            drop,
            keep: kept - drop,
            anew: false,
        };
        self.took(&was, kept, false, entry);
        Ok(())
    }

    /// A change that weighs more than one may: the user is told, and nothing is made.
    fn too_heavy(
        &mut self,
        event: &Value,
        at: &str,
        id: String,
        by: Option<&str>,
        confirm: bool,
    ) -> Applied<()> {
        // Tried on a copy: one that changes nothing, or that is refused, is as a light one.
        let mut trial = self.history.clone();
        let entry = trial.change_entry(event, at, &id, by, self.who.as_deref())?;
        if entry.is_some() {
            self.tell(Problem::TooLarge);
        }
        if confirm {
            self.outputs.push(Output::Declined { id });
        }
        Ok(())
    }

    fn go_to(&mut self, position: f64, id: String, confirm: bool) {
        if confirm && self.stopped {
            self.outputs.push(Output::Declined { id });
            return;
        }
        let was = self.here();
        let Some(entry) = self.history.move_entry(position, &id) else {
            if confirm {
                self.outputs.push(Output::Declined { id });
            }
            return;
        };
        // Kept: it is shown now, and what comes next starts from it.
        self.history.now();
        if confirm {
            self.confirm.push(id);
        } else if self.pending.last().is_some_and(|last| {
            last.get("type").and_then(Value::as_str) == Some("wentTo")
                && !self.sent.contains(&id_of(last))
                && !id_of(last).is_some_and(|id| self.confirm.contains(&id))
        }) {
            // A walk along the timeline: only where it ends is worth writing. A place that was
            // sent may be in the log: forgotten here, it would be taken for somebody else's.
            self.pending.pop();
            self.saved = self.saved.min(self.pending.len());
        }
        let kept = self.whole();
        self.took(&was, kept, false, entry);
    }

    fn bring(
        &mut self,
        base: Value,
        log: &[Value],
        cursor: usize,
        now: String,
        ids: Vec<String>,
    ) -> Applied<()> {
        let mut ids = ids.into_iter();
        let mut id = || {
            ids.next()
                .ok_or_else(|| NotApplied::Odd("too few ids for what is brought".into()))
        };
        let any = |part: &str| {
            base["model"][part]
                .as_array()
                .is_some_and(|all| !all.is_empty())
        };
        let mut changes: Vec<(Value, String, String, Option<&str>)> = Vec::new();
        if any("objects") || any("connections") {
            let at = match log.first().and_then(|first| first["at"].as_str()) {
                Some(at) => at.to_owned(),
                None => now,
            };
            let event = json!({ "type": "workspaceBrought", "workspace": base });
            changes.push((event, at, id()?, None));
        }
        for logged in log {
            let at = logged["at"].as_str().unwrap_or_default().to_owned();
            changes.push((logged["event"].clone(), at, id()?, logged["by"].as_str()));
        }
        // Tried first: one that is refused is not to leave those before it behind.
        let mut trial = self.history.clone();
        for (event, at, _, by) in &changes {
            trial.record(event, at, *by, self.who.as_deref())?;
        }
        for (event, at, id, by) in changes {
            self.change(&event, &at, id, by, false)?;
        }
        let place = self.history.log().len() as f64 - (log.len() as f64 - cursor as f64);
        self.go_to(place, id()?, false);
        Ok(())
    }

    /// All of the log shown is as it was, but for what a restore dropped.
    fn whole(&self) -> Kept {
        Kept {
            drop: 0,
            keep: self.history.log().len(),
            anew: false,
        }
    }

    /// `took`: the history has the change already.
    fn took(&mut self, was: &Workspace, kept: Kept, comments: bool, entry: Value) {
        self.turn += 1;
        self.pending.push(entry);
        self.keep();
        self.outputs
            .push(Output::Show(shown(was, kept, comments, &self.history)));
        self.flush();
    }

    /// The log was cleared: what waited then is gone with it; what was made since goes on.
    fn cleared(&mut self, request: u64, head: u64) -> Applied<()> {
        let Some(at) = self.clears.iter().position(|(open, _)| *open == request) else {
            return Ok(());
        };
        let (_, before) = self.clears.remove(at);
        // Else the room said so first, and this browser has the cleared log and what followed.
        if head > self.head {
            self.head = head;
            self.base = History::empty();
        }
        self.decline(&before);
        self.drop_pending(&before);
        self.keep();
        self.show()?;
        self.clear_over();
        Ok(())
    }

    /// A clear was answered or failed: what waited for that is written, if no other is on its way.
    fn clear_over(&mut self) {
        if matches!(self.writing, Writing::Cleared) {
            self.between(Next::Turn, 1);
        }
    }

    // What others write.

    /// `pull`: takes what is new, at once and without a word.
    fn pull(&mut self) {
        if self.looking.is_some() {
            self.look_again = true;
        } else {
            self.look();
        }
    }

    fn look(&mut self) {
        self.look_again = false;
        if self.busy() || self.stopped || !self.pending.is_empty() {
            return self.looked();
        }
        let request = self.ask(self.head);
        self.looking = Some((request, self.head));
    }

    /// The look is over, but when it was told to look again meanwhile.
    fn looked(&mut self) {
        if self.look_again && !self.stopped {
            return self.look();
        }
        self.looking = None;
        self.outputs.push(Output::Pulled);
    }

    fn received(&mut self, head: u64, entries: Vec<ServerEntry>) -> Applied<()> {
        if self.stopped || head <= self.head {
            return Ok(());
        }
        let follows = entries.first().is_some_and(|e| e.seq == self.head + 1)
            && entries.last().is_some_and(|e| e.seq == head);
        // With changes of this browser waiting, only what it shows already: its own were made
        // after that.
        let seen = self.pending.is_empty() || {
            let shown = self.theirs_ids();
            entries.iter().all(|e| shown.contains(&id_of(&e.entry)))
        };
        let sending = matches!(self.writing, Writing::Append { .. });
        if follows && !sending && self.looking.is_none() && seen {
            return self.take(head, entries);
        }
        self.behind = self.behind.max(head);
        self.pull();
        Ok(())
    }

    /// Entries of the log beyond this browser's head, which come after all it has.
    fn take(&mut self, head: u64, entries: Vec<ServerEntry>) -> Applied<()> {
        self.base.replay(&entries_of(entries))?;
        self.head = head;
        self.keep();
        self.show()
    }

    fn tentative(&mut self, after: u64, entries: Vec<Value>) -> Applied<()> {
        if self.stopped || after < self.head || entries.is_empty() {
            return Ok(());
        }
        // The same changes sent again, after the log moved on: the later word counts.
        let ids = ids_of(&entries);
        self.theirs.retain(|batch| {
            !batch
                .entries
                .iter()
                .any(|entry| ids.contains(&id_of(entry)))
        });
        self.theirs.push(Theirs { after, entries });
        self.show()
    }

    fn theirs_ids(&self) -> HashSet<Option<String>> {
        ids_of(self.theirs.iter().flat_map(|batch| &batch.entries))
    }

    /// Whether all of these are entries this browser wrote or shows already.
    fn known(&self, entries: &[ServerEntry]) -> bool {
        let (mine, theirs) = (ids_of(&self.pending), self.theirs_ids());
        entries.iter().all(|kept| {
            let id = id_of(&kept.entry);
            mine.contains(&id) || theirs.contains(&id)
        })
    }

    /// The history shown: the server's log, then what others said directly, then this browser's own.
    fn show(&mut self) -> Applied<()> {
        let head = self.head;
        self.theirs.retain(|batch| batch.after >= head);
        if self.theirs.is_empty() {
            self.theirs_settled();
        }
        let mut history = self.base.clone();
        for batch in &self.theirs {
            history.replay(&batch.entries)?;
        }
        history.replay(&self.pending)?;
        self.show_history(history);
        Ok(())
    }

    fn show_history(&mut self, history: History) {
        let was = self.here();
        let kept = Kept::between(&self.history, &history);
        let comments = self.history.comments() != history.comments();
        self.outputs
            .push(Output::Show(shown(&was, kept, comments, &history)));
        self.history = history;
        self.turn += 1;
    }

    /// The changes of others shown are settled by the server: who waited for that goes on.
    fn theirs_settled(&mut self) {
        if matches!(self.writing, Writing::Theirs { .. }) {
            self.between(Next::AfterTheirs, 2);
        }
    }

    // What waits, and the writing of it.

    fn drop_pending(&mut self, gone: &HashSet<Option<String>>) {
        let is_gone = |entry: &Value| gone.contains(&id_of(entry));
        if let Some(first) = self.pending.iter().position(is_gone) {
            self.saved = self.saved.min(first);
            self.pending.retain(|entry| !is_gone(entry));
        }
    }

    /// `keep`: the outbox.
    fn keep(&mut self) {
        self.outputs.push(Output::Save {
            after: self.head,
            keep: self.saved,
            put: self.pending[self.saved..].to_vec(),
        });
        self.saved = self.pending.len();
    }

    fn busy(&self) -> bool {
        !matches!(self.writing, Writing::Idle)
    }

    fn between(&mut self, next: Next, turns: u8) {
        self.writing = Writing::Between(next);
        self.outputs.push(Output::GoOn { turns });
    }

    fn flush(&mut self) {
        if self.busy() || self.stopped {
            return;
        }
        self.turn();
    }

    /// The next batch, when something waits; else the writing is done.
    fn turn(&mut self) {
        if self.pending.is_empty() || self.stopped {
            if !self.stopped {
                self.answered();
            }
            self.writing = Writing::Idle;
            self.outputs.push(Output::Settled);
            // What the server said it kept meanwhile, beyond what came back to this browser.
            if self.behind > self.head {
                self.pull();
            }
            return;
        }
        if !self.clears.is_empty() {
            self.writing = Writing::Cleared;
            return;
        }
        // Changes of others shown already, that this browser's own were made after: written once
        // the server has them, so that these go after them at the first go (J134).
        if self.theirs.is_empty() {
            return self.append();
        }
        let wait = self.next();
        self.writing = Writing::Theirs { wait };
        self.outputs.push(Output::Wait {
            wait,
            milliseconds: THEIRS_WAIT,
        });
    }

    /// How many of the first of what waits go into one request: as many as weigh no more together
    /// than there is room for, and at least one, however heavy.
    fn batch(&self) -> usize {
        let mut weight = 0;
        let fits = self.pending.iter().take(MAX_BATCH).take_while(|entry| {
            let first = weight == 0;
            weight += weight_of(entry);
            first || weight <= self.room
        });
        fits.count()
    }

    fn append(&mut self) {
        let batch = self.pending[..self.batch()].to_vec();
        let request = self.next();
        self.outputs.push(Output::Append {
            request,
            after: self.head,
            entries: batch.clone(),
        });
        self.asked_at = self.head;
        self.sent = ids_of(&batch);
        self.writing = Writing::Append { request, batch };
    }

    /// The server answered.
    fn answered(&mut self) {
        if self.failures > 0 {
            self.tell(Problem::Online);
        }
        self.failures = 0;
        self.kept = None;
    }

    /// Whether the answer to a read counts no more, that was asked as the log refused a change:
    /// this browser has learned what is newer since (its clear was answered, the room's word
    /// taken), or is about to (a clear is on its way). The writing goes on from there.
    fn late(&self) -> bool {
        self.head != self.asked_at || !self.clears.is_empty()
    }

    fn ask(&mut self, after: u64) -> u64 {
        let request = self.next();
        self.outputs.push(Output::Read { request, after });
        request
    }

    fn reload(&mut self, then: Problem) {
        let request = self.ask(0);
        self.writing = Writing::Reload { request, then };
    }

    fn go_on(&mut self) {
        let Writing::Between(next) = self.writing else {
            return;
        };
        match next {
            Next::AfterTheirs if !self.theirs.is_empty() => {
                // The server's word is late: the log is read, so that what it holds already of
                // them is taken, and this browser's own go after it without a refusal.
                self.asked_at = self.head;
                let request = self.ask(self.head);
                self.writing = Writing::LookAhead { request };
            }
            // Meanwhile all that waited may have been found written, or cleared, or be about to be.
            Next::AfterTheirs | Next::Looked
                if self.pending.is_empty() || !self.clears.is_empty() =>
            {
                self.turn();
            }
            Next::AfterTheirs | Next::Looked => self.append(),
            Next::Tell(problem) => {
                self.tell(problem);
                self.between(Next::Turn, 1);
            }
            Next::Turn => self.turn(),
            Next::Failed(failure) => self.met(failure),
            Next::NotTakenBack(failure) => self.not_well(failure),
        }
    }

    fn appended(&mut self, request: u64, ok: bool, head: u64) -> Applied<()> {
        let batch = match &mut self.writing {
            Writing::Append {
                request: open,
                batch,
            } if *open == request => std::mem::take(batch),
            _ => return Ok(()),
        };
        self.answered();
        if self.head != self.asked_at {
            // The log was cleared meanwhile, and this with it.
            self.turn();
        } else if ok {
            self.wrote(&batch, head)?;
            self.turn();
        } else {
            let request = self.ask(self.head);
            self.writing = Writing::CatchUp { request };
        }
        Ok(())
    }

    /// `wrote`: these entries are in the server's log, right after what this browser has of it.
    fn wrote(&mut self, batch: &[Value], head: u64) -> Applied<()> {
        self.base.replay(batch)?;
        self.drop_pending(&ids_of(batch));
        self.head = head;
        self.keep();
        // Changes of others shown before these: the server has the last word on them now.
        if !self.theirs.is_empty() {
            self.show()?;
        }
        for id in batch.iter().filter_map(id_of) {
            if let Some(at) = self.confirm.iter().position(|waits| *waits == id) {
                self.confirm.remove(at);
                self.outputs.push(Output::Saved { id });
            }
        }
        Ok(())
    }

    fn read(&mut self, request: u64, head: u64, entries: Vec<ServerEntry>) -> Applied<()> {
        if let Some((open, after)) = self.looking
            && open == request
        {
            // A change was made while the server was asked: it is on its way after the old entry.
            if !self.busy() && self.pending.is_empty() {
                if self.head != after {
                    // What came of a change or a clear meanwhile is newer than this: asked again,
                    // from there.
                    self.look_again = true;
                } else if head > after {
                    self.take(head, entries)?;
                }
            }
            self.looked();
            return Ok(());
        }
        match self.writing {
            Writing::LookAhead { request: open } if open == request => {
                // Taken when it is all of what this browser shows or wrote.
                if head > self.asked_at && self.known(&entries) {
                    self.wrote(&entries_of(entries), head)?;
                }
                self.between(Next::Looked, 1);
            }
            Writing::CatchUp { request: open } if open == request => {
                if !self.late() {
                    if !self.known(&entries) {
                        // Somebody else was first: theirs is the workspace now.
                        self.reload(Problem::Conflict);
                        return Ok(());
                    }
                    // Its own, from a request whose answer got lost, or changes of others it
                    // shows already: its own were made after those, and go after them.
                    self.wrote(&entries_of(entries), head)?;
                }
                self.between(Next::Turn, 1);
            }
            Writing::Reload {
                request: open,
                then,
            } if open == request => {
                if self.late() {
                    self.between(Next::Turn, 2);
                    return Ok(());
                }
                // The workspace as the server has it; what was not written is dropped.
                let mut base = History::empty();
                base.replay(&entries_of(entries))?;
                let waited = ids_of(&self.pending);
                self.decline(&waited);
                self.drop_pending(&waited);
                self.head = head;
                self.keep();
                self.base = base;
                self.show()?;
                self.answered();
                self.between(Next::Tell(then), 1);
            }
            _ => {}
        }
        Ok(())
    }

    fn failed(&mut self, failure: Failure) -> Applied<()> {
        let Failure { request, .. } = failure;
        if let Some(at) = self.clears.iter().position(|(open, _)| *open == request) {
            self.clears.remove(at);
            self.clear_over();
            return Ok(());
        }
        if self.looking.is_some_and(|(open, _)| open == request) {
            // Not answered: the next word of the server brings it (one that came meanwhile, at
            // once), or the next change.
            self.looked();
            return Ok(());
        }
        match self.writing {
            Writing::LookAhead { request: open } if open == request => {
                // Not answered: the append says how things are.
                self.between(Next::Looked, 1);
            }
            Writing::Append { request: open, .. } if open == request => {
                let too_much = failure.status == Some(413.0) && self.head == self.asked_at;
                if !too_much || !self.too_much()? {
                    self.met(failure);
                }
            }
            Writing::CatchUp { request: open } if open == request => {
                self.between(Next::Failed(failure), 1);
            }
            Writing::Reload {
                request: open,
                then,
            } if open == request => {
                if then == Problem::ReadOnly {
                    self.between(Next::NotTakenBack(failure), 1);
                } else {
                    self.between(Next::Failed(failure), 2);
                }
            }
            _ => {}
        }
        Ok(())
    }

    /// The server refused what was sent for its size. Less is sent then; one entry alone is taken
    /// back. `false`: nobody means to refuse so little, and the server is not well.
    fn too_much(&mut self) -> Applied<bool> {
        let Writing::Append { batch, .. } = &self.writing else {
            return Ok(false);
        };
        let (weight, count) = (weight_of_all(batch), batch.len());
        if weight < self.limits.least {
            return Ok(false);
        }
        self.answered();
        if count > 1 {
            // It ends: an entry alone is that entry's refusal.
            self.room = weight / 2;
            self.between(Next::Turn, 1);
        } else {
            let told = self.take_back()?;
            self.between(Next::Tell(told), 1);
        }
        Ok(true)
    }

    /// The first of what waits goes, and what the user did after it stays where it does not need it.
    fn take_back(&mut self) -> Applied<Problem> {
        let mut before = self.base.clone();
        for batch in &self.theirs {
            before.replay(&batch.entries)?;
        }
        let (entries, more) = without_change(&before, &self.pending[0], &self.pending[1..])?;
        let stay = ids_of(&entries);
        let mut gone = ids_of(&self.pending);
        gone.retain(|id| !stay.contains(id));
        self.decline(&gone);
        self.pending = entries;
        self.saved = 0;
        self.keep();
        self.show()?;
        Ok(if more {
            Problem::TakenBackWithMore
        } else {
            Problem::TakenBack
        })
    }

    /// A request of the writing failed.
    fn met(&mut self, failure: Failure) {
        if self.head != self.asked_at {
            // The log was cleared meanwhile, and what was asked for with it.
            self.turn();
        } else if failure.status == Some(403.0) {
            self.reload(Problem::ReadOnly);
        } else {
            self.not_well(failure);
        }
    }

    /// Not refused as something this user may not do; or that, and the log could not be read: the
    /// change is taken back once it can, for the next try is refused again.
    fn not_well(&mut self, failure: Failure) {
        match failure.status {
            Some(401.0) => self.stop(Problem::SignedOut),
            Some(404.0) => self.stop(Problem::Gone),
            _ => {
                // The server did not answer, or not as a server that is well: once more, later.
                let kept = if failure.sign_in_ended {
                    Problem::SignInEnded
                } else {
                    Problem::Offline
                };
                if self.kept != Some(kept) {
                    self.tell(kept);
                }
                self.kept = Some(kept);
                let wait = self.next();
                // 1, 2, 4, 8 and then 15 seconds.
                let milliseconds = (1000u64 << self.failures.min(4)).min(15_000);
                self.failures += 1;
                self.writing = Writing::Backoff { wait };
                self.outputs.push(Output::Wait { wait, milliseconds });
            }
        }
    }

    fn stop(&mut self, problem: Problem) {
        self.stopped = true;
        let waiting = ids_of(&self.pending);
        self.decline(&waiting);
        self.tell(problem);
        self.between(Next::Turn, 1);
    }

    /// These entries will not be written.
    fn decline(&mut self, gone: &HashSet<Option<String>>) {
        let outputs = &mut self.outputs;
        self.confirm.retain(|id| {
            let declined = gone.contains(&Some(id.clone()));
            if declined {
                outputs.push(Output::Declined { id: id.clone() });
            }
            !declined
        });
    }

    /// The server's log, or what another browser said, holds a change the core does not take: what
    /// it adds up to cannot be told. Nothing is written or taken any more; what waits stays in
    /// the outbox, and the history shown as it is.
    fn give_up(&mut self, why: NotApplied) {
        let (NotApplied::Unported(why) | NotApplied::Odd(why)) = why;
        self.stopped = true;
        let waiting = ids_of(&self.pending);
        self.decline(&waiting);
        if self.busy() {
            self.writing = Writing::Idle;
            self.outputs.push(Output::Settled);
        }
        if self.looking.is_some() {
            self.looked();
        }
        self.outputs.push(Output::Unported { why });
    }
}

// The logs a client keeps, by handle, as the histories are (`histories.rs`).

thread_local! {
    static LOGS: RefCell<Vec<Option<Log>>> = const { RefCell::new(Vec::new()) };
}

fn error(text: impl std::fmt::Display) -> String {
    json!({ "error": text.to_string() }).to_string()
}

#[derive(Deserialize)]
struct Waiting {
    after: u64,
    entries: Vec<Value>,
}

#[derive(Deserialize)]
struct Opening {
    who: Option<String>,
    head: u64,
    entries: Vec<ServerEntry>,
    /// What the outbox held; none: nothing waited.
    waiting: Option<Waiting>,
    /// What changes and requests are held to, where a test is to do with less.
    limits: Option<Value>,
}

/// What an input gave, as JSON: `{outputs, writing, looking}` and why a change was not made.
fn answered(log: &mut Log, done: Applied<()>) -> Map<String, Value> {
    let mut answer = Map::new();
    let outputs = std::mem::take(&mut log.outputs);
    answer.insert("outputs".into(), json!(outputs));
    answer.insert("writing".into(), json!(log.busy()));
    answer.insert("looking".into(), json!(log.looking.is_some()));
    if let Err(why) = done {
        refused(&mut answer, why);
    }
    answer
}

/// Says in an answer why the core does not do what was asked: `odd` or `unported`.
fn refused(answer: &mut Map<String, Value>, why: NotApplied) {
    let (field, why) = match why {
        NotApplied::Odd(why) => ("odd", why),
        NotApplied::Unported(why) => ("unported", why),
    };
    answer.insert(field.into(), json!(why));
}

/// `{who?, head, entries, waiting?: {after, entries}}` → `{log, shown, outputs, writing, looking}`
/// or `{unported}`.
pub fn open_json(input: &str) -> String {
    let opening: Opening = match from_text(input) {
        Ok(opening) => opening,
        Err(why) => return error(format!("no log to open: {why}")),
    };
    let (mut log, first) = match Log::open(opening) {
        Ok(opened) => opened,
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            return json!({ "unported": why }).to_string();
        }
    };
    let mut answer = answered(&mut log, Ok(()));
    answer.insert("shown".into(), Value::Object(first));
    let handle = LOGS.with_borrow_mut(|all| match all.iter().position(Option::is_none) {
        Some(free) => {
            all[free] = Some(log);
            free
        }
        None => {
            all.push(Some(log));
            all.len() - 1
        }
    });
    answer.insert("log".into(), json!(handle));
    Value::Object(answer).to_string()
}

fn with(handle: usize, act: impl FnOnce(&mut Log) -> String) -> String {
    LOGS.with_borrow_mut(|all| all.get_mut(handle).and_then(Option::as_mut).map(act))
        .unwrap_or_else(|| error(format!("no log {handle}")))
}

/// The history a log shows, and how often it became another one, lent to what looks at it: a session
/// (`session/mod.rs`), a picture. Only the log changes it. None: there is no such log.
#[cfg(feature = "canvas")]
pub(crate) fn lend<T>(handle: usize, act: impl FnOnce(&mut History, u64) -> T) -> Option<T> {
    LOGS.with_borrow_mut(|all| {
        all.get_mut(handle)
            .and_then(Option::as_mut)
            .map(|log| act(&mut log.history, log.turn))
    })
}

#[cfg(feature = "canvas")]
#[derive(Deserialize)]
struct Filled {
    log: usize,
    head: u64,
    entries: Vec<ServerEntry>,
    waiting: Option<Waiting>,
}

/// `{log, head, entries, waiting?}` → `{outputs, writing, looking}` or `{unported}`: more of the
/// server's log for one opened with none of it, a stretch at a time, and what waited with the last,
/// among whose entries all after `waiting.after` are. It is then as opened with all of it at once:
/// for a core that takes a log over while the page goes on, with no long task.
#[cfg(feature = "canvas")]
pub fn fill_json(input: &str) -> String {
    let filled: Filled = match serde_json::from_str(input) {
        Ok(filled) => filled,
        Err(why) => return error(format!("nothing to fill a log with: {why}")),
    };
    with(filled.log, |log| {
        match log.begin(filled.head, filled.entries, filled.waiting) {
            Ok(()) => Value::Object(answered(log, Ok(()))).to_string(),
            Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
                json!({ "unported": why }).to_string()
            }
        }
    })
}

#[derive(Deserialize)]
struct Given {
    log: usize,
    input: Written,
}

/// `{log, input}` → `{outputs, writing, looking, odd?, unported?}`.
pub fn give_json(input: &str) -> String {
    let given = from_text(input).map_err(|why| why.to_string());
    let (log, input) = match given.and_then(|Given { log, input }| Ok((log, input.input()?))) {
        Ok(given) => given,
        Err(why) => return error(format!("no input of a log: {why}")),
    };
    with(log, |log| {
        let done = log.give(input);
        Value::Object(answered(log, done)).to_string()
    })
}

#[derive(Deserialize)]
struct At {
    log: usize,
    #[serde(default)]
    at: usize,
}

/// `{log, at}` → the workspace after `at` changes of the history shown.
pub fn state_json(input: &str) -> String {
    let Ok(At { log, at }) = from_text(input) else {
        return error("no log and place");
    };
    with(log, |log| {
        if at > log.history.log().len() {
            return error(format!("no state after {at} changes"));
        }
        serde_json::to_string(&*log.history.shared(at)).expect("a workspace is JSON")
    })
}

#[derive(Deserialize)]
struct Stretch {
    log: usize,
    from: usize,
    to: usize,
}

/// `{log, from, to}` → what each change of the history shown did, from the one at `from` up to `to`,
/// in words (`describe::words`): each on what the one before it left, so a stretch costs one state
/// and its changes, not the states of all before.
pub fn words_json(input: &str) -> String {
    let Ok(Stretch { log, from, to }) = from_text(input) else {
        return error("no log and stretch");
    };
    with(log, |log| {
        let to = to.min(log.history.log().len());
        let mut said = Vec::with_capacity(to.saturating_sub(from));
        log.history.along(from, to, |before, event| {
            said.push(crate::describe::words(before, event));
        });
        Value::Array(said).to_string()
    })
}

#[derive(Deserialize)]
struct Trial {
    log: usize,
    event: Value,
    #[serde(default)]
    view: Option<String>,
    #[serde(default)]
    words: bool,
}

/// `{log, event, view?, words?}` → `{changed?, view?, says?}`: what a change would do to the
/// workspace shown, which stays as it is. With `view`, whether it changes anything, and that view
/// as it would be, where there is one then; with `words`, what it would be called. `{odd}` or
/// `{unported}` for one that would not be made.
pub fn try_json(input: &str) -> String {
    let trial = match from_text(input) {
        Ok(trial) => trial,
        Err(why) => return error(format!("no change to try: {why}")),
    };
    let Trial {
        log,
        event,
        view,
        words,
    } = trial;
    with(log, |log| {
        let now = log.history.now();
        let mut answer = Map::new();
        if let Some(view) = view {
            match apply_event(now, &event) {
                Ok(after) => {
                    let changed = matches!(after, Cow::Owned(_));
                    answer.insert("changed".into(), json!(changed));
                    if changed && let Some(view) = after.views.iter().find(|v| v.id == view) {
                        answer.insert("view".into(), json(view));
                    }
                }
                Err(why) => refused(&mut answer, why),
            }
        }
        if words && let Some(says) = crate::describe::words(now, &event).get("says") {
            answer.insert("says".into(), says.clone());
        }
        Value::Object(answer).to_string()
    })
}

#[derive(Deserialize)]
struct Views {
    log: usize,
    views: Vec<String>,
}

/// `{log, views}` → `{views?}`: what opening these views one after the other adds to the workspace
/// shown (`openView`), as the change of a workspace says it; it stays as it is. `{odd}` or
/// `{unported}` where one cannot be opened.
pub fn opened_json(input: &str) -> String {
    let Ok(Views { log, views }) = from_text(input) else {
        return error("no log and views");
    };
    with(log, |log| {
        let now = log.history.shared(log.history.cursor());
        let mut answer = Map::new();
        let mut opened = Cow::Borrowed(&*now);
        for view in &views {
            let more = match open_view(&opened, view) {
                Ok(Cow::Borrowed(_)) => continue,
                Ok(Cow::Owned(more)) => more,
                Err(why) => {
                    refused(&mut answer, why);
                    return Value::Object(answer).to_string();
                }
            };
            opened = Cow::Owned(more);
        }
        if let Some(views) = splice(&now.views, &opened.views) {
            answer.insert("views".into(), views);
        }
        Value::Object(answer).to_string()
    })
}

/// `{log}` → `{}`: the log is let go of.
pub fn free_json(input: &str) -> String {
    let Ok(At { log, .. }) = from_text(input) else {
        return error("no log");
    };
    LOGS.with_borrow_mut(|all| {
        if let Some(place) = all.get_mut(log) {
            *place = None;
        }
    });
    "{}".to_string()
}

/// How many logs are kept: for a client's tests, that what it lets go of is freed.
pub fn kept_json(_input: &str) -> String {
    let count = LOGS.with_borrow(|all| all.iter().filter(|log| log.is_some()).count());
    json!({ "kept": count }).to_string()
}

#[cfg(test)]
mod tests {
    //! The protocol as a client meets it. What the machine does in every case is compared with the
    //! reference in js/__tests__/workspaceLog.spec.ts.
    use super::*;

    fn asked(call: fn(&str) -> String, input: Value) -> Value {
        serde_json::from_str(&call(&input.to_string())).expect("an answer is JSON")
    }

    fn added(id: &str, name: &str) -> Value {
        json!({ "do": "change", "id": id, "at": "2026-01-01T00:00:00.000Z",
            "event": { "type": "objectAdded", "view": "landscape", "kind": "person", "name": name } })
    }

    fn does(answer: &Value) -> Vec<&str> {
        let outputs = answer["outputs"].as_array().expect("outputs");
        outputs.iter().map(|o| o["do"].as_str().unwrap()).collect()
    }

    /// The log another core takes over with: given in stretches, the last with what waited, it is
    /// the one opened with all at once, whether what waited is kept or does not fit any more.
    #[cfg(feature = "canvas")]
    #[test]
    fn a_log_filled_in_stretches_is_the_one_opened_with_all_of_it() {
        let entry = |id: &str, name: &str| {
            let mut entry = added(id, name);
            entry.as_object_mut().expect("an entry").shift_remove("do");
            entry["type"] = json!("change");
            entry
        };
        let names = ["Ann", "Bob", "Cid", "Dan", "Eve"];
        let entries: Vec<Value> = names
            .iter()
            .enumerate()
            .map(|(i, name)| json!({ "seq": i + 1, "entry": entry(&format!("e{}", i + 1), name) }))
            .collect();
        // What waited: none, some that go on from the end, one that arrived and one that did not,
        // and one that others went on without.
        let waiting = [
            Value::Null,
            json!({ "after": 5, "entries": [entry("e6", "Fay")] }),
            json!({ "after": 4, "entries": [entry("e5", "Eve"), entry("e6", "Fay")] }),
            json!({ "after": 3, "entries": [entry("e6", "Fay")] }),
        ];
        let start = |head: u64, entries: &[Value], waiting: &Value| {
            let all = json!({ "who": "Me", "head": head, "entries": entries, "waiting": waiting });
            let mut opened = asked(open_json, all);
            let opened = opened.as_object_mut().expect("an answer");
            opened.shift_remove("shown");
            let log = opened.shift_remove("log").expect("a log");
            (log, Value::Object(opened.clone()))
        };
        for waiting in &waiting {
            for first in 0..=3 {
                let (whole, opened) = start(5, &entries, waiting);
                let (log, _) = start(0, &[], &Value::Null);
                let stretch = json!({ "log": log, "head": first, "entries": entries[..first] });
                assert!(does(&asked(fill_json, stretch)).is_empty());
                let rest = &entries[first..];
                let rest = json!({ "log": log, "head": 5, "entries": rest, "waiting": waiting });
                assert_eq!(asked(fill_json, rest), opened, "{first} first, {waiting}");
                // And goes on as that does.
                for input in [
                    added("e7", "Gil"),
                    json!({ "do": "pull" }),
                    json!({ "do": "restore", "id": "e8" }),
                ] {
                    let [ours, theirs] = [&log, &whole]
                        .map(|log| asked(give_json, json!({ "log": log, "input": input })));
                    assert_eq!(ours, theirs, "{first} first, {input}, {waiting}");
                }
                let [ours, theirs] =
                    [&log, &whole].map(|log| asked(state_json, json!({ "log": log, "at": 5 })));
                assert_eq!(ours, theirs, "{first} first, {waiting}");
                for log in [log, whole] {
                    asked(free_json, json!({ "log": log }));
                }
            }
        }
        let log = asked(open_json, json!({ "head": 0, "entries": [] }))["log"].clone();
        let odd = json!({ "seq": 1, "entry": { "type": "change", "id": "x", "at": "t", "event": { "type": "exampleLoaded", "edition": "2" } } });
        let answer = asked(
            fill_json,
            json!({ "log": log, "head": 1, "entries": [odd] }),
        );
        assert!(answer["unported"].is_string(), "{answer}");
        assert!(asked(fill_json, json!({ "log": log }))["error"].is_string());
        asked(free_json, json!({ "log": log }));
        assert!(
            asked(fill_json, json!({ "log": log, "head": 0, "entries": [] }))["error"].is_string()
        );
    }

    /// Each input with all it must have. Without any one of them it is refused, and named.
    #[test]
    fn an_input_not_as_agreed_is_refused_in_words_and_the_log_goes_on() {
        let log = asked(open_json, json!({ "head": 0, "entries": [] }))["log"].clone();
        let refused = |input: &Value| {
            let answer = asked(give_json, json!({ "log": log, "input": input }));
            answer["error"].as_str().map(str::to_string)
        };
        let whole = [
            added("e1", "Ann"),
            json!({ "do": "comment", "event": {}, "at": "t", "id": "c" }),
            json!({ "do": "move", "position": 0, "id": "m" }),
            json!({ "do": "restore", "id": "r" }),
            json!({ "do": "bring", "base": {}, "log": [], "cursor": 0, "now": "t", "ids": [] }),
            json!({ "do": "received", "head": 0, "entries": [] }),
            json!({ "do": "tentative", "after": 0, "entries": [] }),
            json!({ "do": "read", "request": 99, "head": 0, "entries": [] }),
            json!({ "do": "appended", "request": 99, "ok": true, "head": 0 }),
            json!({ "do": "cleared", "request": 99, "head": 0 }),
            json!({ "do": "failed", "request": 99 }),
            json!({ "do": "waited", "wait": 99 }),
        ];
        for input in &whole {
            for field in input.as_object().expect("an input").keys() {
                let mut less = input.clone();
                less.as_object_mut().expect("an input").shift_remove(field);
                let said = refused(&less).unwrap_or_default();
                assert!(said.starts_with("no input of a log: "), "{less}: {said}");
                assert!(said.contains(&format!("`{field}`")), "{less}: {said}");
            }
        }
        for entry in [
            json!({ "seq": 1 }),
            json!({ "entry": {} }),
            json!({ "seq": -1, "entry": {} }),
        ] {
            for kind in ["received", "read"] {
                let input = json!({ "do": kind, "request": 99, "head": 1, "entries": [entry] });
                assert!(refused(&input).is_some(), "{input}");
            }
        }
        assert!(
            refused(&json!({ "do": "undo" }))
                .expect("words")
                .contains("`undo`")
        );
        assert!(refused(&json!({ "do": "restore", "id": 1 })).is_some());
        for input in [
            json!({ "do": "pull" }),
            json!({ "do": "goOn" }),
            added("e2", "Bob"),
        ] {
            assert_eq!(refused(&input), None, "{input}");
        }
    }

    /// Asked before it is made: what it would do and how it would be said; nobody hears of it.
    #[test]
    fn a_change_that_is_tried_says_what_it_would_do_and_does_nothing() {
        let log = asked(open_json, json!({ "head": 0, "entries": [] }))["log"].clone();
        let give = |input: Value| asked(give_json, json!({ "log": log, "input": input }));
        let of = |event: Value, more: Value| {
            let mut input = json!({ "log": log, "event": event });
            for (field, value) in more.as_object().expect("fields") {
                input[field] = value.clone();
            }
            asked(try_json, input)
        };
        let ann = added("e1", "Ann")["event"].clone();
        let whole = json!({ "view": "landscape", "words": true });
        let tried = of(ann.clone(), whole.clone());
        assert_eq!(tried["changed"], true);
        assert_eq!(tried["view"]["id"], "landscape");
        assert!(tried["view"]["positions"]["Ann"]["x"].is_number());
        assert_eq!(tried["says"], r#"Added person "Ann""#);
        // Only what was asked for, and no view that is not there after it.
        assert_eq!(
            of(ann.clone(), json!({ "words": true })),
            json!({ "says": r#"Added person "Ann""# })
        );
        assert_eq!(
            of(ann.clone(), json!({ "view": "inside-Web" })),
            json!({ "changed": true })
        );
        let state = |at: usize| asked(state_json, json!({ "log": log, "at": at }));
        assert_eq!(state(0)["model"]["objects"], json!([]));
        assert_eq!(state(1)["error"], "no state after 1 changes");
        // The state it is tried on is the one shown.
        give(added("e1", "Ann"));
        let renamed =
            |name: &str| json!({ "type": "objectRenamed", "object": "Ann", "name": name });
        assert_eq!(of(renamed("Ann"), whole.clone())["changed"], false);
        assert_eq!(of(renamed("Ann"), whole.clone()).get("view"), None);
        let bea = of(renamed("Bea"), whole.clone());
        assert_eq!(bea["changed"], true);
        assert_eq!(bea["says"], r#"Renamed "Ann" to "Bea""#);
        give(json!({ "do": "move", "position": 0, "id": "m1" }));
        assert_eq!(of(renamed("Bea"), whole.clone())["changed"], false);
        // What it would refuse it says, and what it is not asked as agreed.
        assert!(of(json!({ "type": "objectAdded", "name": 5 }), whole.clone())["odd"].is_string());
        assert!(asked(try_json, json!({ "log": log }))["error"].is_string());
        assert!(asked(try_json, json!({ "log": 99, "event": ann }))["error"].is_string());
        asked(free_json, json!({ "log": log }));
    }

    /// A view as the editor shows it: what opening adds, and nothing of it in the log.
    #[test]
    fn views_are_opened_in_turn_and_the_log_stays_as_it_is() {
        let log = asked(open_json, json!({ "head": 0, "entries": [] }))["log"].clone();
        asked(
            give_json,
            json!({ "log": log, "input": added("e1", "Ann") }),
        );
        let opened = |views: Value| asked(opened_json, json!({ "log": log, "views": views }));
        // There as it is, or not there at all: nothing.
        for views in [
            json!([]),
            json!(["landscape"]),
            json!(["nowhere", "inside-Bob"]),
        ] {
            assert_eq!(opened(views.clone()), json!({}), "{views}");
        }
        let inside = opened(json!(["landscape", "inside-Ann"]));
        assert_eq!(inside["views"]["from"], 1);
        assert_eq!(inside["views"]["to"], 1);
        assert_eq!(inside["views"]["put"][0]["id"], "inside-Ann");
        assert_eq!(inside["views"]["put"][0]["scope"], "Ann");
        assert_eq!(inside.as_object().map(Map::len), Some(1));
        asked(
            give_json,
            json!({ "log": log, "input": added("e2", "Bob") }),
        );
        let both = opened(json!(["inside-Ann", "inside-Bob"]));
        assert_eq!(both["views"]["put"].as_array().map(Vec::len), Some(2));
        let state = asked(state_json, json!({ "log": log, "at": 2 }));
        assert_eq!(state["views"].as_array().map(Vec::len), Some(1));
        assert!(asked(opened_json, json!({ "log": log }))["error"].is_string());
        assert!(asked(opened_json, json!({ "log": 99, "views": [] }))["error"].is_string());
        asked(free_json, json!({ "log": log }));
    }

    /// What is refused half-way would be there in part, and said not to be there at all.
    #[test]
    fn what_is_brought_is_taken_whole_or_not_at_all() {
        let opened = asked(open_json, json!({ "head": 0, "entries": [] }));
        let log = opened["log"].clone();
        let give = |input: Value| asked(give_json, json!({ "log": log, "input": input }));
        let of = |name: Value| {
            json!({ "at": "2026-01-01T00:00:00.000Z",
                "event": { "type": "objectAdded", "view": "landscape", "kind": "person", "name": name } })
        };
        let bring = |last: Value| {
            json!({ "do": "bring", "log": [of("Ann".into()), of(last)], "cursor": 2,
                "base": { "model": { "objects": [], "connections": [] }, "views": [] },
                "now": "2026-01-01T00:00:00.000Z", "ids": ["b1", "b2", "b3"] })
        };
        let refused = give(bring(5.into()));
        assert!(refused["odd"].is_string(), "{refused}");
        assert_eq!(does(&refused), Vec::<&str>::new());
        let taken = give(bring("Ben".into()));
        assert_eq!(does(&taken), ["save", "show", "append", "save", "show"]);
        assert_eq!(taken["outputs"][0]["put"][0]["id"], "b1");
        asked(free_json, json!({ "log": log }));
    }

    #[test]
    fn a_change_is_kept_shown_and_written_and_a_late_answer_does_nothing() {
        let opened = asked(open_json, json!({ "head": 0, "entries": [] }));
        let log = opened["log"].clone();
        let give = |input: Value| asked(give_json, json!({ "log": log, "input": input }));
        let made = give(added("e1", "Ann"));
        assert_eq!(does(&made), ["save", "show", "append"]);
        assert_eq!(made["writing"], true);
        assert_eq!(
            made["outputs"][1]["log"]["put"].as_array().unwrap().len(),
            1
        );
        let request = made["outputs"][2]["request"].clone();

        // One request at a time: the next change waits for the answer.
        let next = give(added("e2", "Ben"));
        assert_eq!(does(&next), ["save", "show"]);
        assert_eq!(next["outputs"][0]["keep"], 1);
        assert_eq!(next["outputs"][0]["put"][0]["id"], "e2");

        let answer = json!({ "do": "appended", "request": request, "ok": true, "head": 1 });
        let written = give(answer.clone());
        assert_eq!(does(&written), ["save", "append"]);
        assert_eq!(written["outputs"][1]["after"], 1);
        // The same answer again, and one to nothing that was asked.
        assert_eq!(does(&give(answer)), Vec::<&str>::new());
        assert_eq!(
            does(&give(json!({ "do": "waited", "wait": 99 }))),
            Vec::<&str>::new()
        );

        asked(free_json, json!({ "log": log }));
        assert!(
            asked(give_json, json!({ "log": log, "input": { "do": "pull" } }))["error"].is_string()
        );
    }

    #[test]
    fn requests_that_fail_are_tried_again_after_ever_longer_waits() {
        let opened = asked(open_json, json!({ "head": 0, "entries": [] }));
        let give = |input: Value| asked(give_json, json!({ "log": opened["log"], "input": input }));
        let mut answer = give(added("e1", "Ann"));
        let mut waits = Vec::new();
        for _ in 0..7 {
            let append = answer["outputs"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()
                .clone();
            assert_eq!(append["do"], "append");
            let failed =
                give(json!({ "do": "failed", "request": append["request"], "status": 500 }));
            let wait = failed["outputs"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()
                .clone();
            waits.push(wait["milliseconds"].as_u64().unwrap());
            let over = give(json!({ "do": "waited", "wait": wait["wait"] }));
            assert_eq!(does(&over), ["goOn"]);
            answer = give(json!({ "do": "goOn" }));
        }
        assert_eq!(waits, [1000, 2000, 4000, 8000, 15_000, 15_000, 15_000]);
        asked(free_json, json!({ "log": opened["log"] }));
    }
}
