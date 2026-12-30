//! A shared session, the side that shares (apps/web collab/session.ts `HostSession` and
//! sharing.ts `hostSharing`, J19). Its change log is the truth, and it is the server of that log
//! for its guests, who read and write it through their connection to it. It says who is there and
//! where everybody's pointer is.
//!
//! It sits in a room on the server for the handshake, where a guest finds it. When that lets go,
//! the session goes on with who talks directly, and the seat is taken again.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::said::{PEOPLE_COLOURS, Person, entries_of, place, pointer_of, shown, tidy_name};
use super::way::{Heard, Way};
use super::{ANSWER_WITHIN, Desk, Ice, Input, Wait, later};
use crate::js::{self, Unparsed};

/// The host's id among the people of a session.
const HOST: &str = "host";
/// What a client says when a session does not begin.
const NO_ROOM: &str = "Sharing needs the site's meeting point for browsers, and it does not answer. Try again in a moment.";

struct Guest {
    /// The way to them.
    way: u64,
    /// Somebody, once they have said their name.
    person: Option<Person>,
    /// They have said it over the way they have now.
    greeted: bool,
}

/// A request of a guest that the client's own log answers.
struct Asked {
    way: u64,
    guest: String,
    /// The number the guest gave it.
    id: Value,
    writes: bool,
}

/// Asking for the host's seat in the room.
struct Sitting {
    socket: u64,
    /// How often it was tried again; 0: as the session begins.
    attempt: i32,
    /// The wait for the room's answer, once the socket is open.
    wait: Option<u64>,
}

struct Session {
    me: Person,
    guests: IndexMap<String, Guest>,
}

pub(super) struct Host {
    room: String,
    secret: String,
    workspace: String,
    on: bool,
    session: Option<Session>,
    sitting: Option<Sitting>,
    /// The socket of the seat it has.
    seat: Option<u64>,
    ice: Ice,
    /// The direct connections by guest, made or being made.
    peers: HashMap<String, u64>,
    /// The guests who found no direct way: what is said to them goes through the room.
    relays: IndexMap<String, u64>,
    /// Every way there is, with the guest at its end.
    ways: HashMap<u64, (String, Option<Way>)>,
    asked: HashMap<u64, Asked>,
}

impl Host {
    pub fn open(
        desk: &mut Desk,
        room: String,
        secret: String,
        name: &str,
        workspace: String,
    ) -> Self {
        let me = Person {
            id: HOST.into(),
            name: tidy_name(Some(name)),
            colour: PEOPLE_COLOURS[0],
            role: None,
        };
        let session = Session {
            me,
            guests: IndexMap::new(),
        };
        let mut host = Host {
            room,
            secret,
            workspace,
            on: false,
            session: Some(session),
            sitting: None,
            seat: None,
            ice: Ice::default(),
            peers: HashMap::new(),
            relays: IndexMap::new(),
            ways: HashMap::new(),
            asked: HashMap::new(),
        };
        desk.state("starting");
        host.sit(desk, 0);
        host
    }

    pub fn given(&mut self, desk: &mut Desk, input: Input) {
        match input {
            Input::Dialled { socket } => self.dialled(desk, socket),
            Input::Heard { socket, text } => self.heard(desk, socket, &text),
            Input::HungUp { socket, .. } => self.hung_up(desk, socket),
            Input::Unsealed { way, piece, text } => {
                if let Some((_, Some(open))) = self.ways.get_mut(&way) {
                    open.unsealed(piece, text);
                }
                self.listen(desk, way);
            }
            Input::Connected { way } => {
                if let Some((guest, open)) = self.ways.get_mut(&way) {
                    *open = Some(Way::direct(way));
                    let guest = guest.clone();
                    self.add(guest, way);
                }
            }
            Input::NoWay { way } => {
                if let Some((guest, _)) = self.ways.remove(&way) {
                    self.peers.remove(&guest);
                }
            }
            Input::Arrived { way, text } => {
                if let Some((_, Some(open))) = self.ways.get_mut(&way)
                    && let Some(message) = open.arrived(desk, &text)
                {
                    self.said(desk, way, &message);
                }
            }
            Input::Disconnected { way } => {
                self.gone(desk, way);
                self.ways.remove(&way);
            }
            Input::Point { at } => self.tell_all(desk, &said_from(HOST, at), None),
            Input::Moved { head } => {
                self.tell_all(desk, &json!({ "t": "moved", "head": head }), None)
            }
            Input::Answered { request, data } => self.answered(desk, request, data),
            Input::Refused { request, status } => {
                if let Some(asked) = self.asked.remove(&request) {
                    self.refuse(desk, asked.way, &asked.id, status.unwrap_or(500));
                }
            }
            Input::Stop => self.stop(desk),
            _ => {}
        }
    }

    pub fn waited(&mut self, desk: &mut Desk, number: u64, wait: Wait) {
        match wait {
            Wait::Pointer { way, who } => {
                if let Some((_, Some(open))) = self.ways.get_mut(&way) {
                    open.waited(desk, &who);
                }
            }
            Wait::Answer => {
                let waits = |sitting: &Sitting| sitting.wait == Some(number);
                if self.sitting.as_ref().is_some_and(waits) {
                    self.not_seated(desk);
                }
            }
            Wait::Seat { attempt } => {
                if self.session.is_some() && self.on {
                    self.sit(desk, attempt);
                }
            }
            Wait::Again | Wait::Silence { .. } | Wait::LetGo { .. } => {}
        }
    }

    /// Asks for the host's seat in the room.
    fn sit(&mut self, desk: &mut Desk, attempt: i32) {
        self.sitting = Some(Sitting {
            socket: desk.dial(&self.room),
            attempt,
            wait: None,
        });
    }

    fn dialled(&mut self, desk: &mut Desk, socket: u64) {
        let Some(sitting) = &mut self.sitting else {
            return;
        };
        if sitting.socket == socket {
            sitting.wait = Some(desk.wait(ANSWER_WITHIN, Wait::Answer));
            let said = json!({ "type": "host", "secret": self.secret });
            desk.send(socket, said, false);
        }
    }

    /// The room does not answer, or not with the seat: the session does not begin, or the seat is
    /// asked for again, a little later each time.
    fn not_seated(&mut self, desk: &mut Desk) {
        let Some(sitting) = self.sitting.take() else {
            return;
        };
        desk.hang_up(sitting.socket);
        if sitting.attempt > 0 {
            let attempt = sitting.attempt + 1;
            desk.wait(later(attempt - 1), Wait::Seat { attempt });
            return;
        }
        self.session = None;
        desk.state("off");
        desk.put(json!({ "do": "failed", "why": NO_ROOM }));
    }

    fn seated(&mut self, desk: &mut Desk, sitting: Sitting, message: &Value) {
        if let Some(wait) = sitting.wait {
            desk.waits.remove(&wait);
        }
        self.seat = Some(sitting.socket);
        self.ice = Ice::of(message);
        if sitting.attempt > 0 {
            return;
        }
        let Some(session) = &self.session else {
            // Stopped while it asked for its seat: the web app's own code throws here, and the
            // seat stays taken.
            return desk.put(json!({ "do": "odd", "why": "stopped before the room answered" }));
        };
        self.on = true;
        desk.put(json!({ "do": "people", "people": session.people(), "you": HOST }));
        desk.state("on");
    }

    fn heard(&mut self, desk: &mut Desk, socket: u64, text: &str) {
        let message = match js::parse(text) {
            Ok(message) => message,
            Err(Unparsed::Odd(_)) => return,
            Err(Unparsed::Unported(why)) => {
                return desk.put(json!({ "do": "unported", "why": why }));
            }
        };
        let kind = message.get("type").and_then(Value::as_str);
        if self
            .sitting
            .as_ref()
            .is_some_and(|one| one.socket == socket)
        {
            match kind {
                Some("hosting") => {
                    if let Some(sitting) = self.sitting.take() {
                        self.seated(desk, sitting, &message);
                    }
                }
                Some("nobody" | "full" | "refused") => self.not_seated(desk),
                _ => {}
            }
            return;
        }
        if self.seat != Some(socket) {
            return;
        }
        let named = |field: &str| message.get(field).and_then(Value::as_str);
        match kind {
            Some("joined") => {
                let Some(guest) = named("peer") else { return };
                if message.get("ice").is_some_and(|ice| !ice.is_null()) {
                    self.ice = Ice::of(&message);
                }
                let way = desk.connect(socket, Some(guest), false, &self.ice);
                self.peers.insert(guest.into(), way);
                self.ways.insert(way, (guest.into(), None));
            }
            Some("signal") => {
                if let Some(way) = named("from").and_then(|from| self.peers.get(from)) {
                    let data = &message["data"];
                    desk.put(json!({ "do": "signalled", "way": way, "data": data }));
                }
            }
            Some("relay") => {
                if let Some(guest) = named("from") {
                    self.relayed(desk, socket, guest, named("data"));
                }
            }
            Some("left") => {
                let way = named("peer").and_then(|guest| self.relays.shift_remove(guest));
                if let Some(way) = way {
                    self.end(desk, way);
                }
            }
            _ => {}
        }
    }

    /// A guest who found no direct way, or one that brought no answer, says so by taking this one.
    fn relayed(&mut self, desk: &mut Desk, socket: u64, guest: &str, data: Option<&str>) {
        let way = match self.relays.get(guest) {
            Some(way) => *way,
            None => {
                if let Some(way) = self.peers.remove(guest) {
                    desk.disconnect(way);
                    self.ways.remove(&way);
                }
                let way = desk.number();
                let open = Way::relay(way, socket, Some(guest.into()), true);
                self.relays.insert(guest.into(), way);
                self.ways.insert(way, (guest.into(), Some(open)));
                self.add(guest.into(), way);
                way
            }
        };
        if let (Some(data), Some((_, Some(open)))) = (data, self.ways.get_mut(&way)) {
            open.received(desk, data);
        }
    }

    /// The server let go: who talked through it was sent away by it, and the seat is taken again
    /// so that the next guest finds the host.
    fn hung_up(&mut self, desk: &mut Desk, socket: u64) {
        if self
            .sitting
            .as_ref()
            .is_some_and(|one| one.socket == socket)
        {
            return self.not_seated(desk);
        }
        if self.seat != Some(socket) {
            return;
        }
        self.seat = None;
        for (_, way) in std::mem::take(&mut self.relays) {
            self.end(desk, way);
        }
        desk.wait(later(0), Wait::Seat { attempt: 1 });
    }

    /// The other end of a way through the room is gone.
    fn end(&mut self, desk: &mut Desk, way: u64) {
        if let Some((_, Some(open))) = self.ways.get_mut(&way) {
            open.end();
        }
        self.listen(desk, way);
    }

    /// Takes what came through the room.
    fn listen(&mut self, desk: &mut Desk, way: u64) {
        while let Some((_, Some(open))) = self.ways.get_mut(&way)
            && let Some(heard) = open.next(desk)
        {
            match heard {
                Heard::Message(message) => self.said(desk, way, &message),
                Heard::Gone => {
                    self.gone(desk, way);
                    self.ways.remove(&way);
                }
            }
        }
    }

    /// A guest's client is connected. It is somebody once it has said its name. The same `id` again
    /// is the same guest by another way, as the first brought them no answer: they stay who they are.
    fn add(&mut self, id: String, way: u64) {
        if let Some(session) = &mut self.session {
            let before = session.guests.get_mut(&id);
            let guest = Guest {
                way,
                person: before.and_then(|guest| guest.person.take()),
                greeted: false,
            };
            session.guests.insert(id, guest);
        }
    }

    fn send(&mut self, desk: &mut Desk, way: u64, message: Value) {
        if let Some((_, Some(open))) = self.ways.get_mut(&way) {
            open.send(desk, message);
        }
    }

    fn refuse(&mut self, desk: &mut Desk, way: u64, id: &Value, status: u16) {
        self.send(
            desk,
            way,
            json!({ "t": "answer", "id": id, "status": status }),
        );
    }

    fn tell_all(&mut self, desk: &mut Desk, message: &Value, but: Option<&str>) {
        let Some(session) = &self.session else { return };
        let guests = session.guests.iter();
        let ways: Vec<u64> = guests
            .filter(|(id, guest)| Some(id.as_str()) != but && guest.greeted)
            .map(|(_, guest)| guest.way)
            .collect();
        for way in ways {
            self.send(desk, way, message.clone());
        }
    }

    /// The connection to a guest is gone.
    fn gone(&mut self, desk: &mut Desk, way: u64) {
        let Some((id, _)) = self.ways.get(&way) else {
            return;
        };
        let id = id.clone();
        let Some(session) = &mut self.session else {
            return;
        };
        let guest = session.guests.shift_remove(&id);
        if guest.is_none_or(|guest| guest.person.is_none()) {
            return;
        }
        let people = json!(session.people());
        self.tell_all(desk, &json!({ "t": "people", "people": people }), None);
        self.tell_all(desk, &said_from(&id, None), None);
        desk.put(shown("pointer", &id, None));
        desk.put(json!({ "do": "people", "people": people, "you": HOST }));
    }

    fn said(&mut self, desk: &mut Desk, way: u64, message: &Value) {
        let Some((id, _)) = self.ways.get(&way) else {
            return;
        };
        let id = id.clone();
        let Some(session) = &mut self.session else {
            return;
        };
        let kind = message.get("t").and_then(Value::as_str);
        let Some(guest) = session.guests.get_mut(&id) else {
            return;
        };
        let way = guest.way;
        if kind == Some("hello") {
            if guest.greeted {
                return;
            }
            guest.greeted = true;
            let known = guest.person.is_some();
            if !known {
                session.welcome(&id, message.get("name").and_then(Value::as_str));
            }
            let people = json!(session.people());
            let welcome =
                json!({ "t": "welcome", "you": id, "workspace": self.workspace, "people": people });
            self.send(desk, way, welcome);
            if known {
                return;
            }
            self.tell_all(desk, &json!({ "t": "people", "people": people }), Some(&id));
            return desk.put(json!({ "do": "people", "people": people, "you": HOST }));
        }
        // Nobody reads or writes who has not said who they are.
        if !guest.greeted {
            return;
        }
        if kind == Some("pointer") {
            if let Some(at) = place(message, pointer_of) {
                self.tell_all(desk, &said_from(&id, at.clone()), Some(&id));
                desk.put(shown("pointer", &id, at));
            }
            return;
        }
        let Some(request) = message.get("id").filter(|id| id.is_number()) else {
            return;
        };
        let after = message.get("after").filter(|after| after.is_number());
        let entries = entries_of(message.get("entries"));
        let mut step = match (kind, after, entries) {
            (Some("read"), Some(after), _) => json!({ "do": "read", "after": after }),
            (Some("append"), Some(after), Some(entries)) => {
                json!({ "do": "append", "after": after, "entries": entries })
            }
            _ => return self.refuse(desk, way, request, 400),
        };
        let number = desk.number();
        let asked = Asked {
            way,
            guest: id,
            id: request.clone(),
            writes: kind == Some("append"),
        };
        self.asked.insert(number, asked);
        step["request"] = json!(number);
        desk.put(step);
    }

    /// The client's own log answered what a guest asked.
    fn answered(&mut self, desk: &mut Desk, request: u64, data: Value) {
        let Some(asked) = self.asked.remove(&request) else {
            return;
        };
        let written = asked.writes && data["ok"] == true;
        let head = data["head"].clone();
        let answer = json!({ "t": "answer", "id": asked.id, "data": data });
        self.send(desk, asked.way, answer);
        if written {
            // The host's own editor takes it, and the other guests hear of it.
            desk.put(json!({ "do": "wrote" }));
            self.tell_all(
                desk,
                &json!({ "t": "moved", "head": head }),
                Some(&asked.guest),
            );
        }
    }

    /// Stops sharing: everybody is told, and let go.
    fn stop(&mut self, desk: &mut Desk) {
        if let Some(session) = self.session.take() {
            for guest in session.guests.values() {
                self.send(desk, guest.way, json!({ "t": "bye" }));
                if let Some((_, Some(open))) = self.ways.get_mut(&guest.way) {
                    open.close(desk);
                }
            }
        }
        // The goodbye to those who are talked to through the room is on its way through it: a
        // socket is hung up behind what was sent.
        if let Some(socket) = self.seat.take() {
            desk.hang_up(socket);
        }
        self.relays.clear();
        for (_, way) in self.peers.drain() {
            desk.disconnect(way);
        }
        self.on = false;
        desk.state("off");
        desk.nobody();
    }
}

impl Session {
    fn people(&self) -> Vec<Person> {
        let guests = self
            .guests
            .values()
            .filter_map(|guest| guest.person.clone());
        std::iter::once(self.me.clone()).chain(guests).collect()
    }

    /// Who said their name gets a colour of their own, as long as there are.
    fn welcome(&mut self, id: &str, name: Option<&str>) {
        let taken: Vec<&str> = self.people().iter().map(|person| person.colour).collect();
        let free = PEOPLE_COLOURS.into_iter().find(|one| !taken.contains(one));
        let colour = free.unwrap_or(PEOPLE_COLOURS[self.guests.len() % PEOPLE_COLOURS.len()]);
        if let Some(guest) = self.guests.get_mut(id) {
            guest.person = Some(Person {
                id: id.into(),
                name: tidy_name(name),
                colour,
                role: None,
            });
        }
    }
}

/// `{t: "pointer", from, at?}`.
fn said_from(from: &str, at: Option<Value>) -> Value {
    let mut said = json!({ "t": "pointer", "from": from });
    if let Some(at) = at {
        said["at"] = at;
    }
    said
}
