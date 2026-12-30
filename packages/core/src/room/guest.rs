//! A shared session, the side of a guest (apps/web collab/session.ts `GuestSession` and
//! sharing.ts `joinSharing`, J19): finds the host in the room of a link, directly or else through
//! the room, and has the host's log as a server of its own would give it.

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::said::{shown, tidy_name};
use super::way::{Heard, Way};
use super::{ANSWER_WITHIN, Desk, Ice, Input, WELCOME_WITHIN, Wait};
use crate::js::{self, Unparsed};

/// The hello among the requests that wait for the host.
const HELLO: i64 = -1;

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    /// The socket of the room is being opened.
    Dialling,
    /// The room is to say whether there is a host, and a seat.
    Asking,
    /// A direct way is being found.
    Connecting,
    /// The host is to welcome this guest.
    Greeting,
    /// In the session, or once in it.
    In,
    /// It never came into the session.
    Failed,
}

pub(super) struct Guest {
    socket: u64,
    name: String,
    /// Whether the link has a key that seals: without one no way leads through the room.
    key: bool,
    stage: Stage,
    /// The wait for the answer of the room, or of the host.
    wait: Option<u64>,
    /// The direct connection, made or tried.
    peer: u64,
    way: Option<Way>,
    direct: bool,
    /// The room is still there to go through.
    room: bool,
    /// The session is over: ended or left.
    over: bool,
    you: String,
    asked: i64,
    /// What the host was asked: its number there, and the client's.
    waiting: IndexMap<i64, u64>,
}

impl Guest {
    pub fn open(desk: &mut Desk, room: &str, name: &str, key: bool) -> Self {
        Guest {
            socket: desk.dial(room),
            name: tidy_name(Some(name)),
            key,
            stage: Stage::Dialling,
            wait: None,
            peer: 0,
            way: None,
            direct: true,
            room: true,
            over: false,
            you: String::new(),
            asked: 0,
            waiting: IndexMap::new(),
        }
    }

    pub fn given(&mut self, desk: &mut Desk, input: Input) {
        match input {
            Input::Dialled { .. } if self.stage == Stage::Dialling => {
                self.stage = Stage::Asking;
                self.wait = Some(desk.wait(ANSWER_WITHIN, Wait::Answer));
                desk.send(self.socket, json!({ "type": "join" }), false);
            }
            Input::Heard { text, .. } => self.heard(desk, &text),
            Input::HungUp { .. } => match self.stage {
                Stage::Dialling | Stage::Asking => self.fail(desk, "unreachable"),
                // Who talks directly needs the room no more.
                _ => self.end_relay(desk),
            },
            Input::Connected { way } if self.stage == Stage::Connecting => {
                self.greet(desk, Way::direct(way), WELCOME_WITHIN);
            }
            Input::NoWay { .. } if self.stage == Stage::Connecting => self.through_the_room(desk),
            Input::Unsealed { piece, text, .. } => {
                if let Some(way) = &mut self.way {
                    way.unsealed(piece, text);
                }
                self.listen(desk);
            }
            // Not what still comes over a way that was given up.
            Input::Arrived { text, .. } if self.direct => {
                if let Some(message) = self.way.as_mut().and_then(|way| way.arrived(desk, &text)) {
                    self.said(desk, &message);
                }
            }
            Input::Disconnected { .. } if self.direct => self.end(desk, "lost"),
            Input::Point { at } if !self.over => {
                let mut said = json!({ "t": "pointer" });
                if let Some(at) = at {
                    said["at"] = at;
                }
                self.send(desk, said);
            }
            Input::Read { request, after } => {
                self.ask(desk, request, json!({ "t": "read", "after": after }));
            }
            Input::Append {
                request,
                after,
                entries,
            } => {
                let asked = json!({ "t": "append", "after": after, "entries": entries });
                self.ask(desk, request, asked);
            }
            // A guest changes the workspace with the others; to empty it is the host's.
            Input::Clear { request } => refused(desk, request, &json!(403)),
            Input::Stop if self.stage == Stage::In => self.leave(desk),
            _ => {}
        }
    }

    pub fn waited(&mut self, desk: &mut Desk, number: u64, wait: Wait) {
        match wait {
            Wait::Pointer { who, .. } => {
                if let Some(way) = &mut self.way {
                    way.waited(desk, &who);
                }
            }
            Wait::Answer if self.wait == Some(number) => match self.stage {
                Stage::Asking => self.fail(desk, "unreachable"),
                Stage::Greeting if self.direct => self.give_up(desk, "silent"),
                Stage::Greeting => self.fail(desk, "noWay"),
                _ => {}
            },
            _ => {}
        }
    }

    /// The link does not lead into a session. `why`: `unreachable`, `nobody`, `full`, `noWay`.
    fn fail(&mut self, desk: &mut Desk, why: &str) {
        if matches!(self.stage, Stage::Connecting | Stage::Greeting) {
            desk.disconnect(self.peer);
        }
        self.stage = Stage::Failed;
        self.way = None;
        desk.hang_up(self.socket);
        desk.put(json!({ "do": "failed", "why": why }));
    }

    fn heard(&mut self, desk: &mut Desk, text: &str) {
        let message = match js::parse(text) {
            Ok(message) => message,
            Err(Unparsed::Odd(_)) => return,
            Err(Unparsed::Unported(why)) => {
                return desk.put(json!({ "do": "unported", "why": why }));
            }
        };
        let kind = message.get("type").and_then(Value::as_str);
        match (self.stage, kind) {
            (Stage::Asking, Some("joining")) => {
                self.stage = Stage::Connecting;
                let ice = Ice::of(&message);
                self.peer = desk.connect(self.socket, None, true, &ice);
            }
            (Stage::Asking, Some(why @ ("nobody" | "full"))) => self.fail(desk, why),
            (Stage::Asking, Some("refused")) => self.fail(desk, "unreachable"),
            (Stage::Connecting | Stage::Greeting, Some("signal")) if self.direct => {
                let data = &message["data"];
                desk.put(json!({ "do": "signalled", "way": self.peer, "data": data }));
            }
            (Stage::Greeting | Stage::In, Some("relay")) => {
                let data = message.get("data").and_then(Value::as_str);
                if let (Some(way), Some(data)) = (&mut self.way, data) {
                    way.received(desk, data);
                }
            }
            (Stage::Connecting | Stage::Greeting | Stage::In, Some("ended")) => {
                self.end_relay(desk)
            }
            _ => {}
        }
    }

    /// Through the room, sealed with the key of the link. Without one no way leads there.
    fn through_the_room(&mut self, desk: &mut Desk) {
        if !self.key || !self.room {
            return self.fail(desk, "noWay");
        }
        self.direct = false;
        let way = desk.number();
        self.greet(
            desk,
            Way::relay(way, self.socket, None, true),
            ANSWER_WITHIN,
        );
    }

    /// Gives up a direct way that opened and brought no welcome. It is closed once the other leads
    /// there: the host then has the same guest on, whom nobody saw go. `why`: `silent` (so too where the
    /// hello was refused), `broke`.
    fn give_up(&mut self, desk: &mut Desk, why: &str) {
        desk.put(json!({ "do": "gaveUp", "why": why }));
        self.through_the_room(desk);
    }

    /// The room says that the host is gone, or the room is.
    fn end_relay(&mut self, desk: &mut Desk) {
        self.room = false;
        if let Some(way) = &mut self.way {
            way.end();
        }
        self.listen(desk);
    }

    /// A way to the host is open: says who is there, and learns who else is `within` that time.
    fn greet(&mut self, desk: &mut Desk, way: Way, within: f64) {
        self.stage = Stage::Greeting;
        self.way = Some(way);
        self.waiting.insert(HELLO, 0);
        self.send(desk, json!({ "t": "hello", "name": self.name }));
        self.wait = Some(desk.wait(within, Wait::Answer));
    }

    fn send(&mut self, desk: &mut Desk, message: Value) {
        if let Some(way) = &mut self.way {
            way.send(desk, message);
        }
    }

    /// Asks the host's log. A session that is over answers as a server whose workspace is gone.
    fn ask(&mut self, desk: &mut Desk, request: u64, mut asked: Value) {
        if self.over || self.way.is_none() {
            return refused(desk, request, &json!(404));
        }
        self.asked += 1;
        self.waiting.insert(self.asked, request);
        asked["id"] = json!(self.asked);
        self.send(desk, asked);
    }

    /// What is on its way to the host gets no answer any more.
    fn refuse_all(&mut self, desk: &mut Desk) {
        for (id, request) in std::mem::take(&mut self.waiting) {
            if id != HELLO {
                refused(desk, request, &json!(404));
            } else if self.stage == Stage::Greeting {
                self.fail(desk, "noWay");
            }
        }
    }

    /// Leaves the session; nobody is told that it ended, it was left.
    fn leave(&mut self, desk: &mut Desk) {
        if !self.over {
            self.over = true;
            if let Some(way) = &mut self.way {
                way.close(desk);
            }
            if !self.direct {
                // Leaving is leaving the room: the server tells the host, behind the last word.
                desk.hang_up(self.socket);
            }
            self.refuse_all(desk);
        }
        desk.state("off");
        desk.nobody();
    }

    /// The session is over: the host stopped sharing (`bye`), or the connection is lost.
    fn end(&mut self, desk: &mut Desk, why: &str) {
        if self.over {
            return;
        }
        // Not welcomed yet: there was no session to end. Another way leads there, unless they stopped.
        if self.stage == Stage::Greeting {
            return match why {
                "lost" if self.direct => self.give_up(desk, "broke"),
                _ => self.fail(desk, "noWay"),
            };
        }
        self.over = true;
        desk.state("off");
        desk.nobody();
        desk.put(json!({ "do": "ended", "why": why }));
        self.refuse_all(desk);
    }

    /// Takes what came through the room.
    fn listen(&mut self, desk: &mut Desk) {
        while let Some(heard) = self.way.as_mut().and_then(|way| way.next(desk)) {
            match heard {
                Heard::Message(message) => self.said(desk, &message),
                Heard::Gone => self.end(desk, "lost"),
            }
        }
    }

    fn say_people(&self, desk: &mut Desk, message: &Value) {
        desk.put(json!({ "do": "people", "people": message["people"], "you": self.you }));
    }

    fn said(&mut self, desk: &mut Desk, message: &Value) {
        match message.get("t").and_then(Value::as_str) {
            Some("welcome") => {
                self.waiting.shift_remove(&HELLO);
                if self.stage != Stage::Greeting {
                    return self.say_people(desk, message);
                }
                self.stage = Stage::In;
                self.you = message["you"].as_str().unwrap_or_default().into();
                self.say_people(desk, message);
                let workspace = &message["workspace"];
                desk.put(json!({ "do": "joined", "workspace": workspace, "you": self.you }));
                desk.state("on");
                if self.direct {
                    // Two who talk directly need the room no more.
                    desk.hang_up(self.socket);
                } else {
                    desk.disconnect(self.peer);
                }
            }
            Some("people") => self.say_people(desk, message),
            Some("moved") => desk.put(json!({ "do": "moved" })),
            Some("pointer") => {
                let from = message["from"].as_str().unwrap_or_default();
                desk.put(shown("pointer", from, message.get("at").cloned()));
            }
            Some("bye") => self.end(desk, "bye"),
            Some("answer") => {
                let id = message.get("id").and_then(Value::as_i64);
                let Some(request) = id.and_then(|id| self.waiting.shift_remove(&id)) else {
                    return;
                };
                match (id, message.get("status")) {
                    (Some(HELLO), None) => {}
                    (Some(HELLO), Some(_)) if self.direct => self.give_up(desk, "silent"),
                    (Some(HELLO), Some(_)) => self.fail(desk, "noWay"),
                    (_, Some(status)) => refused(desk, request, status),
                    (_, None) => {
                        let data = &message["data"];
                        desk.put(json!({ "do": "answered", "request": request, "data": data }));
                    }
                }
            }
            _ => {}
        }
    }
}

fn refused(desk: &mut Desk, request: u64, status: &Value) {
    desk.put(json!({ "do": "refused", "request": request, "status": status }));
}
