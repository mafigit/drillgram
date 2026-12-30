//! Working together (#120, slice 3): the rules of apps/web's `collab/` of what is sent, taken,
//! dropped and passed on, as state machines behind a handle. Being in the room of a workspace by
//! account ([`live`], [`mesh`]), sharing one by a link ([`host`]) and joining it ([`guest`]).
//! Sockets, WebRTC, timers, the clock and what seals a message are the client's: the core is given
//! what happened and answers what to do. The room itself, where it is in our hands, is
//! [`meeting`]. docs/agents/core.md ("Working together") is the protocol.

mod guest;
mod host;
mod live;
mod meeting;
mod mesh;
mod said;
mod way;

use std::cell::RefCell;
use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::from_text::from_text;
use crate::steps;

/// The room, or the host, gave no answer in this time: it is not there.
const ANSWER_WITHIN: f64 = 10_000.0;
/// A direct way that opened and brings no welcome in this time is given up for the one through the
/// room: it opened a moment ago, so the welcome is one message there and one back.
const WELCOME_WITHIN: f64 = 3_000.0;
/// A direct way between two of a workspace that opened and brings nothing in this time is given up for
/// the one through the room: who is on it says so as it opens.
const HEARD_WITHIN: f64 = 3_000.0;
/// A direct way that was left for the room is listened to this long after the other side went over too.
const LISTENED_FOR: f64 = 3_000.0;
/// A server that does not take a connection in this time is not there.
const OPEN_WITHIN: u32 = 10_000;
/// A connection with nothing to say is closed on its way sooner or later: this often, a word.
const WORD_EVERY: u32 = 25_000;
/// Two that find no direct way to each other in this time talk through the room. A direct way is
/// found in a second or two where there is one.
const CONNECT_WITHIN: u32 = 8_000;
/// Without a STUN server only clients of one network connect directly, at once; the others need
/// not wait long.
const CONNECT_WITHIN_ALONE: u32 = 3_000;

/// How long to wait before a lost connection is made again, for the `attempt` before it (from 0).
fn later(attempt: i32) -> f64 {
    (1000.0 * 2_f64.powi(attempt)).min(15_000.0)
}

/// The servers a connection is found through, as the room names them.
#[derive(Clone, Debug, Default, Deserialize)]
struct Ice(Value);

impl Ice {
    fn of(message: &Value) -> Self {
        Ice(message["ice"].clone())
    }
}

/// What a wait is for.
#[derive(Clone, Debug)]
enum Wait {
    /// A pointer that is said through the room has its turn again.
    Pointer { way: u64, who: String },
    /// Something of this seat is to have come over the direct way to it.
    Silence { seat: String },
    /// The direct way to this seat that was left is closed.
    LetGo { seat: String },
    /// The room or the host is to have answered.
    Answer,
    /// The room is entered again.
    Again,
    /// The host's seat is asked for again.
    Seat { attempt: i32 },
}

/// A direct connection: whom its handshake is with, and through which socket it goes.
struct Peer {
    socket: u64,
    to: Option<String>,
}

/// What a room is to have done, in order, and what it waits for.
#[derive(Default)]
struct Desk {
    now: f64,
    outputs: Vec<Value>,
    numbers: u64,
    waits: HashMap<u64, Wait>,
    peers: HashMap<u64, Peer>,
    state: Option<&'static str>,
}

impl Desk {
    fn put(&mut self, output: Value) {
        self.outputs.push(output);
    }

    /// Whether this is among what is to be done now.
    fn said(&self, what: &str) -> bool {
        self.outputs.iter().any(|output| output["do"] == what)
    }

    fn number(&mut self) -> u64 {
        self.numbers += 1;
        self.numbers
    }

    fn wait(&mut self, milliseconds: f64, what: Wait) -> u64 {
        let number = self.number();
        self.waits.insert(number, what);
        self.put(json!({ "do": "wait", "wait": number, "milliseconds": milliseconds }));
        number
    }

    /// Whether this client is in: `starting`, `on` or `off`, said when it changes.
    fn state(&mut self, state: &'static str) {
        if self.state.unwrap_or("off") != state {
            self.put(json!({ "do": "state", "state": state }));
        }
        self.state = Some(state);
    }

    /// Nobody is there any more: no people, no pointers, nothing selected.
    fn nobody(&mut self) {
        self.put(json!({ "do": "nobody" }));
    }

    /// Opens a socket to the room of a shared session.
    fn dial(&mut self, room: &str) -> u64 {
        let socket = self.number();
        self.put(json!({ "do": "dial", "socket": socket, "room": room, "within": OPEN_WITHIN, "word": "ping", "every": WORD_EVERY }));
        socket
    }

    /// Says something to the room. `seal`: its `data` is sealed first.
    fn send(&mut self, socket: u64, message: Value, seal: bool) {
        let mut send = json!({ "do": "send", "socket": socket, "message": message });
        if seal {
            send["seal"] = json!(true);
        }
        self.put(send);
    }

    fn hang_up(&mut self, socket: u64) {
        self.put(json!({ "do": "hangUp", "socket": socket }));
    }

    /// Has a direct connection made, with who is at this seat, or the host.
    fn connect(&mut self, socket: u64, to: Option<&str>, offers: bool, ice: &Ice) -> u64 {
        let way = self.number();
        let named = ice.0.as_array().is_some_and(|servers| !servers.is_empty());
        let within = if named {
            CONNECT_WITHIN
        } else {
            CONNECT_WITHIN_ALONE
        };
        self.put(json!({ "do": "connect", "way": way, "offers": offers, "ice": ice.0, "within": within }));
        let to = to.map(str::to_string);
        self.peers.insert(way, Peer { socket, to });
        way
    }

    fn disconnect(&mut self, way: u64) {
        if self.peers.remove(&way).is_some() {
            self.put(json!({ "do": "disconnect", "way": way }));
        }
    }

    /// A piece of this side's handshake, passed on by the room.
    fn signal(&mut self, way: u64, data: &Value) {
        let Some(peer) = self.peers.get(&way) else {
            return;
        };
        let mut message = json!({ "type": "signal" });
        if let Some(to) = &peer.to {
            message["to"] = json!(to);
        }
        message["data"] = data.clone();
        self.send(peer.socket, message, false);
    }
}

/// What a client tells a room.
#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
enum Input {
    /// A socket is open; it said something; it is closed, or was never opened.
    Dialled {
        socket: u64,
    },
    Heard {
        socket: u64,
        text: String,
    },
    HungUp {
        socket: u64,
        code: Option<u16>,
    },
    /// A sealed piece was opened; no text: it was not sealed with the key of this session.
    Unsealed {
        way: u64,
        piece: u64,
        text: Option<String>,
    },
    /// A piece of the handshake of a direct connection, for the other side.
    Signal {
        way: u64,
        data: Value,
    },
    /// A direct connection is open; there is none to be had; it said something; it is gone.
    Connected {
        way: u64,
    },
    NoWay {
        way: u64,
    },
    Arrived {
        way: u64,
        text: String,
    },
    Disconnected {
        way: u64,
    },
    /// A wait is over.
    Waited {
        wait: u64,
    },
    /// Where this client points, what it has selected; nowhere and nothing without them.
    Point {
        at: Option<Value>,
    },
    Select {
        selection: Option<Value>,
    },
    /// This client's changes, on their way to the server.
    Entries {
        after: Value,
        entries: Value,
    },
    /// The host's own editor wrote to the log.
    Moved {
        head: Value,
    },
    /// The host's log answered a guest's request, or refused it.
    Answered {
        request: u64,
        data: Value,
    },
    Refused {
        request: u64,
        status: Option<u16>,
    },
    /// The log of the session, asked by a guest's editor.
    Read {
        request: u64,
        after: Value,
    },
    Append {
        request: u64,
        after: Value,
        entries: Value,
    },
    Clear {
        request: u64,
    },
    /// Leaves, or stops sharing.
    Stop,
}

enum Kind {
    Live(live::Live),
    Host(host::Host),
    Guest(guest::Guest),
}

struct Room {
    desk: Desk,
    kind: Kind,
}

impl Room {
    fn given(&mut self, input: Input) {
        let desk = &mut self.desk;
        match input {
            Input::Signal { way, data } => desk.signal(way, &data),
            // One that no longer matters is not taken back; it does nothing.
            Input::Waited { wait: number } => {
                let Some(wait) = desk.waits.remove(&number) else {
                    return;
                };
                match &mut self.kind {
                    Kind::Live(live) => live.waited(desk, wait),
                    Kind::Host(host) => host.waited(desk, number, wait),
                    Kind::Guest(guest) => guest.waited(desk, number, wait),
                }
            }
            input => {
                // What was closed here says nothing any more, and one that is gone is closed.
                let known = match &input {
                    Input::NoWay { way } | Input::Disconnected { way } => {
                        desk.peers.remove(way).is_some()
                    }
                    Input::Connected { way } | Input::Arrived { way, .. } => {
                        desk.peers.contains_key(way)
                    }
                    _ => true,
                };
                if !known {
                    return;
                }
                match &mut self.kind {
                    Kind::Live(live) => live.given(desk, input),
                    Kind::Host(host) => host.given(desk, input),
                    Kind::Guest(guest) => guest.given(desk, input),
                }
            }
        }
    }
}

thread_local! {
    static ROOMS: RefCell<Vec<Option<Room>>> = const { RefCell::new(Vec::new()) };
}

#[derive(Deserialize)]
#[serde(tag = "as", rename_all = "camelCase")]
enum Opening {
    /// In the room of a workspace, by account.
    /// `role`: this user's, as the workspace was opened.
    Live { now: f64, role: Option<String> },
    /// Shares a workspace by a link: `room` is the name the secret opens.
    Host {
        now: f64,
        room: String,
        secret: String,
        name: String,
        workspace: String,
    },
    /// Joins the session of a link; `key`: whether the link has a key that seals.
    Guest {
        now: f64,
        room: String,
        name: String,
        key: bool,
    },
}

#[derive(Deserialize)]
struct Given {
    room: usize,
    now: f64,
    input: Input,
}

#[derive(Deserialize)]
struct Handle {
    room: usize,
}

fn error(why: impl std::fmt::Display) -> String {
    json!({ "error": why.to_string() }).to_string()
}

fn outputs(room: &mut Room) -> Value {
    Value::Array(std::mem::take(&mut room.desk.outputs))
}

/// `{as, now, …}` → `{room, outputs}`.
pub fn open_json(input: &str) -> String {
    let opening: Opening = match from_text(input) {
        Ok(opening) => opening,
        Err(why) => return error(why),
    };
    let mut desk = Desk::default();
    let kind = match opening {
        Opening::Live { now, role } => {
            desk.now = now;
            Kind::Live(live::Live::open(&mut desk, role))
        }
        Opening::Host {
            now,
            room,
            secret,
            name,
            workspace,
        } => {
            desk.now = now;
            Kind::Host(host::Host::open(&mut desk, room, secret, &name, workspace))
        }
        Opening::Guest {
            now,
            room,
            name,
            key,
        } => {
            desk.now = now;
            Kind::Guest(guest::Guest::open(&mut desk, &room, &name, key))
        }
    };
    let mut room = Room { desk, kind };
    let outputs = outputs(&mut room);
    ROOMS.with_borrow_mut(|all| {
        let number = match all.iter().position(Option::is_none) {
            Some(free) => free,
            None => {
                all.push(None);
                all.len() - 1
            }
        };
        all[number] = Some(room);
        json!({ "room": number, "outputs": outputs }).to_string()
    })
}

/// `{room, now, input}` → `{outputs}`.
pub fn give_json(input: &str) -> String {
    let given: Given = match from_text(input) {
        Ok(given) => given,
        Err(why) => return error(why),
    };
    with(given.room, |room| {
        room.desk.now = given.now;
        room.given(given.input);
        json!({ "outputs": outputs(room) })
    })
}

fn with(number: usize, act: impl FnOnce(&mut Room) -> Value) -> String {
    ROOMS.with_borrow_mut(|all| match all.get_mut(number).and_then(Option::as_mut) {
        Some(room) => act(room).to_string(),
        None => error(format!("no room {number}")),
    })
}

/// `{room}` → `{seat, direct, relayed}`: this client's seat, and the seats it talks to directly
/// and through the room; of a room by account.
pub fn ways_json(input: &str) -> String {
    let handle: Handle = match from_text(input) {
        Ok(handle) => handle,
        Err(why) => return error(why),
    };
    with(handle.room, |room| match &room.kind {
        Kind::Live(live) => {
            let (direct, relayed) = live.mesh.ways();
            json!({ "seat": live.mesh.you, "direct": direct, "relayed": relayed })
        }
        _ => json!({ "error": "no room of a workspace" }),
    })
}

/// `{room}` → `{}`. Its sockets, connections and waits are the client's to close.
pub fn free_json(input: &str) -> String {
    match from_text::<Handle>(input) {
        Ok(handle) => {
            let gone = ROOMS.with_borrow_mut(|all| all.get_mut(handle.room).and_then(Option::take));
            drop(gone);
            "{}".into()
        }
        Err(why) => error(why),
    }
}

/// How many rooms are open: for a client's tests.
pub fn kept_json(_input: &str) -> String {
    let count = ROOMS.with_borrow(|all| all.iter().flatten().count());
    json!({ "kept": count }).to_string()
}

/// What is asked that needs no room and no step.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Rule {
    /// `tidyName`.
    TidyName { typed: Option<String> },
    /// `selectionsShown`.
    SelectionsShown(said::Shown),
    /// `ROOM_NAME`: whether this can be the name of a room.
    IsRoom { name: String },
    /// `onClose` of the room for the handshake.
    Left {
        seats: Vec<meeting::Seat>,
        gone: meeting::Seat,
    },
}

/// `{op, …}` → its answer.
pub fn rule_json(input: &str) -> String {
    match from_text(input) {
        Ok(Rule::TidyName { typed }) => json!(said::tidy_name(typed.as_deref())),
        Ok(Rule::SelectionsShown(asked)) => said::selections_shown(&asked),
        Ok(Rule::IsRoom { name }) => json!(meeting::is_room(&name)),
        Ok(Rule::Left { seats, gone }) => meeting::left(&seats, &gone),
        Err(why) => Value::Object(Map::from_iter([("error".into(), json!(why.to_string()))])),
    }
    .to_string()
}

/// `{room, seats, from, text}` → the first step of a work, or what came of it: `{do: "effects"}`.
pub fn heard_json(input: &str) -> String {
    match from_text(input) {
        Ok(told) => steps::begin(|client| meeting::heard(client, told)).to_string(),
        Err(why) => error(why),
    }
}
