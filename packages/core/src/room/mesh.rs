//! Working together by account (apps/web collab/mesh.ts, J134): the clients that have one
//! workspace open, as they talk to each other. The server's room says who is there, with the name
//! and the role it knows them by, and passes on what one says to another, saying from whom: nothing
//! a client says of itself is believed. Each connects directly to the others, to `MAX_DIRECT` at
//! most: who comes into a room of 8 or more, and two that find no direct way, talk through the
//! room. There is no host: each writes its own changes to the server's log itself. What goes
//! between them is where the pointers are, what is selected, and each change as it is made.

use indexmap::IndexMap;
use serde::Deserialize;
use serde_json::{Value, json};

use super::said::{PEOPLE_COLOURS, Person, entries_of, place, pointer_of, selection_of, shown};
use super::way::{Heard, Way};
use super::{Desk, Ice};

/// Direct connections a client keeps at most: every change of a diagram goes to every one.
const MAX_DIRECT: usize = 7;

/// Somebody in the room, as the server knows them. `colour`: a number no other seat has.
#[derive(Clone, Deserialize)]
struct Seat {
    id: String,
    name: String,
    role: String,
    colour: usize,
}

/// The way to another seat.
enum To {
    /// It is to begin: its offer is waited for.
    Waiting,
    /// A direct one is being found; its number.
    Connecting(u64),
    Direct(Way),
    /// Through the room.
    Relay(Way),
}

struct Other {
    role: String,
    to: To,
}

impl Other {
    fn is_direct(&self) -> bool {
        matches!(self.to, To::Connecting(_) | To::Direct(_))
    }

    /// The number of its direct connection, made or being made.
    fn connection(&self) -> Option<u64> {
        match &self.to {
            To::Connecting(way) => Some(*way),
            To::Direct(way) => Some(way.number),
            To::Waiting | To::Relay(_) => None,
        }
    }

    fn open(&mut self) -> Option<&mut Way> {
        match &mut self.to {
            To::Direct(way) | To::Relay(way) => Some(way),
            To::Waiting | To::Connecting(_) => None,
        }
    }
}

/// What the room says (`FromLive`).
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum FromLive {
    /// To who comes in: who they are in the room, and everybody there, them too.
    Welcome {
        you: String,
        ice: Ice,
        seats: Vec<Seat>,
    },
    Joined {
        seat: Seat,
    },
    Left {
        seat: String,
    },
    Role {
        seat: String,
        role: String,
    },
    /// A piece of the handshake of another client, `from` as the server says.
    Signal {
        from: String,
        #[serde(default)]
        data: Value,
    },
    /// What another client said through the room.
    Relay {
        from: String,
        data: Value,
    },
    /// What the log of the workspace kept: entries after the head this client may have.
    Kept {
        head: Value,
        entries: Value,
    },
    #[serde(other)]
    Unknown,
}

fn is_offer(data: &Value) -> bool {
    data["description"]["type"] == "offer"
}

pub(super) struct Mesh {
    /// The socket of the room.
    socket: u64,
    pub you: String,
    ice: Ice,
    /// Everybody in the room, this client too, in the order the server has them.
    seats: Vec<Seat>,
    others: IndexMap<String, Other>,
    over: bool,
    /// What this client has selected: said to each other one as the way to it opens.
    selection: Option<Value>,
}

impl Mesh {
    pub fn new(socket: u64) -> Self {
        Mesh {
            socket,
            you: String::new(),
            ice: Ice::default(),
            seats: Vec::new(),
            others: IndexMap::new(),
            over: false,
            selection: None,
        }
    }

    /// This client's own role, as the room has it.
    pub fn role(&self) -> Option<&str> {
        let own = self.seats.iter().find(|seat| seat.id == self.you)?;
        Some(&own.role)
    }

    /// The seats it talks to directly, and those through the room.
    pub fn ways(&self) -> (Vec<&String>, Vec<&String>) {
        let all = |fits: fn(&To) -> bool| {
            let found = self.others.iter().filter(move |(_, other)| fits(&other.to));
            found.map(|(id, _)| id).collect()
        };
        (
            all(|to| matches!(to, To::Direct(_))),
            all(|to| matches!(to, To::Relay(_))),
        )
    }

    fn people(&self) -> Vec<Person> {
        let seats = self.seats.iter();
        seats
            .map(|seat| Person {
                id: seat.id.clone(),
                name: seat.name.clone(),
                colour: PEOPLE_COLOURS[seat.colour % PEOPLE_COLOURS.len()],
                role: Some(seat.role.clone()),
            })
            .collect()
    }

    fn say_people(&self, desk: &mut Desk) {
        desk.put(json!({ "do": "people", "people": self.people(), "you": self.you }));
    }

    /// Something the room said. Gives whether it let this client in.
    pub fn heard(&mut self, desk: &mut Desk, message: Value) -> bool {
        if self.over {
            return false;
        }
        let Ok(message) = serde_json::from_value(message) else {
            return false;
        };
        let entered = matches!(message, FromLive::Welcome { .. });
        match message {
            FromLive::Welcome { you, ice, seats } => {
                self.you = you;
                self.ice = ice;
                self.seats = seats.clone();
                let others = seats.into_iter().filter(|seat| seat.id != self.you);
                let others: Vec<Seat> = others.collect();
                // Into a room of 8 or more: through the room, to everybody.
                let crowded = others.len() > MAX_DIRECT;
                for seat in others {
                    self.add(desk, &seat);
                    if crowded || self.connections() >= MAX_DIRECT {
                        self.relay(desk, &seat.id);
                    } else {
                        self.connect(desk, &seat.id, true);
                    }
                }
                self.say_people(desk);
            }
            FromLive::Joined { seat } => {
                let crowded = self.seats.len() > MAX_DIRECT;
                self.seats.retain(|known| known.id != seat.id);
                self.add(desk, &seat);
                // Who comes begins the handshake; who is in a room of 8 or more talks through it.
                if crowded || self.connections() >= MAX_DIRECT {
                    self.relay(desk, &seat.id);
                }
                self.seats.push(seat);
                self.say_people(desk);
            }
            FromLive::Left { seat } => {
                self.drop(desk, &seat);
                self.others.shift_remove(&seat);
                self.seats.retain(|known| known.id != seat);
                desk.put(shown("pointer", &seat, None));
                desk.put(shown("selection", &seat, None));
                self.say_people(desk);
            }
            FromLive::Role { seat, role } => {
                for known in self.seats.iter_mut().filter(|known| known.id == seat) {
                    known.role = role.clone();
                }
                if let Some(other) = self.others.get_mut(&seat) {
                    other.role = role.clone();
                }
                self.say_people(desk);
                if seat == self.you {
                    desk.put(json!({ "do": "role", "role": role }));
                }
            }
            FromLive::Signal { from, data } => self.signalled(desk, &from, data),
            FromLive::Relay { from, data } => {
                let Some(data) = data.as_str().filter(|_| self.others.contains_key(&from)) else {
                    return false;
                };
                // The other side takes this way: so does this one.
                self.relay(desk, &from);
                if let Some(way) = self.others.get_mut(&from).and_then(Other::open) {
                    way.received(desk, data);
                }
                self.listen(desk, &from);
            }
            FromLive::Kept { head, entries } => {
                if head.is_number() && entries.is_array() {
                    desk.put(json!({ "do": "kept", "head": head, "entries": entries }));
                }
            }
            FromLive::Unknown => {}
        }
        entered
    }

    /// Where this client's pointer is; nowhere when it left the canvas.
    pub fn point(&mut self, desk: &mut Desk, at: Option<Value>) {
        self.tell_all(desk, said_at("pointer", at));
    }

    /// What this client has selected; nothing when it selects nothing. Its own state, no change: a
    /// viewer's is said too.
    pub fn select(&mut self, desk: &mut Desk, selection: Option<Value>) {
        self.selection = selection.clone();
        self.tell_all(desk, said_at("selection", selection));
    }

    /// This client's changes, on their way to the server after the entry numbered `after`.
    pub fn entries(&mut self, desk: &mut Desk, after: Value, entries: Value) {
        self.tell_all(
            desk,
            json!({ "t": "entries", "after": after, "entries": entries }),
        );
    }

    /// This client leaves: every connection is closed.
    pub fn close(&mut self, desk: &mut Desk) {
        self.over = true;
        let ids: Vec<String> = self.others.keys().cloned().collect();
        for id in ids {
            self.drop(desk, &id);
        }
        self.others.clear();
    }

    /// Direct connections, made or being made.
    fn connections(&self) -> usize {
        self.others
            .values()
            .filter(|other| other.is_direct())
            .count()
    }

    fn add(&mut self, desk: &mut Desk, seat: &Seat) {
        self.drop(desk, &seat.id);
        let other = Other {
            role: seat.role.clone(),
            to: To::Waiting,
        };
        self.others.insert(seat.id.clone(), other);
    }

    fn tell_all(&mut self, desk: &mut Desk, message: Value) {
        for way in self.others.values_mut().filter_map(Other::open) {
            way.send(desk, message.clone());
        }
    }

    /// Begins to find a direct way to a seat; `offers`: this side begins the handshake.
    fn connect(&mut self, desk: &mut Desk, id: &str, offers: bool) -> u64 {
        let way = desk.connect(self.socket, Some(id), offers, &self.ice);
        if let Some(other) = self.others.get_mut(id) {
            other.to = To::Connecting(way);
        }
        way
    }

    fn signalled(&mut self, desk: &mut Desk, from: &str, data: Value) {
        let Some(other) = self.others.get(from) else {
            return;
        };
        if let Some(way) = other.connection() {
            desk.put(json!({ "do": "signalled", "way": way, "data": data }));
        } else if matches!(other.to, To::Waiting) && self.connections() < MAX_DIRECT {
            let way = self.connect(desk, from, false);
            desk.put(json!({ "do": "signalled", "way": way, "data": data }));
        } else if is_offer(&data) {
            // No more direct connections here: the other side need not wait for one.
            self.unable(desk, from);
        }
    }

    /// Whom a direct connection of this number is to, while it is the way to them.
    fn whose(&self, way: u64) -> Option<String> {
        let mut others = self.others.iter();
        let found = others.find(|(_, other)| other.connection() == Some(way));
        found.map(|(id, _)| id.clone())
    }

    /// A direct connection is open.
    pub fn connected(&mut self, desk: &mut Desk, way: u64) {
        let Some(id) = self.whose(way) else { return };
        self.others[&id].to = To::Direct(Way::direct(way));
        self.greet(desk, &id);
    }

    /// No direct way was found. The other side is told: it may still wait for an offer that was
    /// never made, and would say nothing to this one until then.
    pub fn no_way(&mut self, desk: &mut Desk, way: u64) {
        if let Some(id) = self.whose(way) {
            self.unable(desk, &id);
        }
    }

    /// Says that there is no direct way from here, and goes on through the room.
    fn unable(&mut self, desk: &mut Desk, id: &str) {
        let unable = json!({ "type": "signal", "to": id, "data": { "unable": true } });
        desk.send(self.socket, unable, false);
        self.relay(desk, id);
    }

    /// A direct connection broke: on through the room.
    pub fn disconnected(&mut self, desk: &mut Desk, way: u64) {
        if let Some(id) = self.whose(way) {
            self.relay(desk, &id);
        }
    }

    fn relay(&mut self, desk: &mut Desk, id: &str) {
        let known = self.others.get(id);
        if known.is_none_or(|other| matches!(other.to, To::Relay(_))) {
            return;
        }
        self.drop(desk, id);
        let way = Way::relay(desk.number(), self.socket, Some(id.to_string()), false);
        self.others[id].to = To::Relay(way);
        self.greet(desk, id);
    }

    /// A way to a seat is open: it learns what this client has selected.
    fn greet(&mut self, desk: &mut Desk, id: &str) {
        let Some(selection) = self.selection.clone() else {
            return;
        };
        if let Some(way) = self.others.get_mut(id).and_then(Other::open) {
            way.send(desk, said_at("selection", Some(selection)));
        }
    }

    /// Lets go of the way to a seat.
    fn drop(&mut self, desk: &mut Desk, id: &str) {
        let Some(other) = self.others.get_mut(id) else {
            return;
        };
        match std::mem::replace(&mut other.to, To::Waiting) {
            To::Waiting => {}
            To::Connecting(way) => desk.disconnect(way),
            To::Direct(mut way) | To::Relay(mut way) => way.close(desk),
        }
    }

    /// A frame came over a direct connection.
    pub fn arrived(&mut self, desk: &mut Desk, way: u64, frame: &str) {
        let Some(id) = self.whose(way) else { return };
        let open = self.others.get_mut(&id).and_then(Other::open);
        if let Some(message) = open.and_then(|way| way.arrived(desk, frame)) {
            self.said(desk, &id, &message);
        }
    }

    /// Takes what came through the room.
    fn listen(&mut self, desk: &mut Desk, id: &str) {
        while let Some(way) = self.others.get_mut(id).and_then(Other::open)
            && let Some(heard) = way.next(desk)
        {
            if let Heard::Message(message) = heard {
                self.said(desk, id, &message);
            }
        }
    }

    /// The wait of a pointer is over.
    pub fn waited(&mut self, desk: &mut Desk, way: u64, who: &str) {
        let mut ways = self.others.values_mut().filter_map(Other::open);
        if let Some(way) = ways.find(|one| one.number == way) {
            way.waited(desk, who);
        }
    }

    fn said(&mut self, desk: &mut Desk, from: &str, message: &Value) {
        match message.get("t").and_then(Value::as_str) {
            Some("pointer") => {
                if let Some(at) = place(message, pointer_of) {
                    desk.put(shown("pointer", from, at));
                }
            }
            // Selecting changes nothing: a viewer's selection counts as anybody's.
            Some("selection") => {
                if let Some(at) = place(message, selection_of) {
                    desk.put(shown("selection", from, at));
                }
            }
            Some("entries") => {
                // A viewer changes nothing: what comes from a seat the server named viewer is not
                // taken.
                if self.others[from].role == "viewer" {
                    return;
                }
                let after = message.get("after").and_then(Value::as_f64);
                let after = after.filter(|after| after.fract() == 0.0 && *after >= 0.0);
                if let (Some(entries), Some(_)) = (entries_of(message.get("entries")), after) {
                    let after = &message["after"];
                    desk.put(json!({ "do": "entries", "after": after, "entries": entries }));
                }
            }
            _ => {}
        }
    }
}

/// `{t, at?}`.
fn said_at(what: &str, at: Option<Value>) -> Value {
    match at {
        Some(at) => json!({ "t": what, "at": at }),
        None => json!({ "t": what }),
    }
}
