//! The room of a shared session as the server for the handshake keeps it (apps/web
//! collab/rooms.ts, J19): who is in it, and who gets which message. Two browsers meet here to find
//! each other; what two without a direct way say to each other is passed on, sealed by them.
//!
//! No state of its own: who sits in the room is given with every call, and what is to be done
//! comes back as a list. The hash of a secret and the servers for a connection are the client's
//! ([`crate::steps`]).

use serde::Deserialize;
use serde_json::{Value, json};

use crate::js::{self, Unparsed};
use crate::steps::{Client, Done, Stop};

/// A host and this many guests: every guest is a connection of the host's browser.
const MAX_GUESTS: usize = 12;
/// A message of the handshake is a few thousand characters.
const MAX_MESSAGE: usize = 32_000;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Role {
    Host,
    Guest,
}

/// Somebody connected. No role: connected, and has not said yet what for.
#[derive(Deserialize)]
pub(super) struct Seat {
    id: String,
    role: Option<Role>,
}

#[derive(Deserialize)]
pub(super) struct Told {
    room: String,
    /// Everybody connected, the speaker too.
    seats: Vec<Seat>,
    from: Seat,
    text: String,
}

/// What a browser says to the room.
enum Said {
    /// "I share this room": the secret the room's name was made from proves it.
    Host {
        secret: String,
    },
    Join,
    /// `signal` or `relay`, passed on as it is.
    Passed {
        to: Option<String>,
        kind: String,
        data: Option<Value>,
    },
}

fn send(to: &str, message: Value) -> Value {
    json!({ "do": "send", "to": to, "message": message })
}

fn close(id: &str) -> Value {
    json!({ "do": "close", "id": id })
}

fn passed(kind: &str, from: Option<&str>, data: Option<Value>) -> Value {
    let mut message = json!({ "type": kind });
    if let Some(from) = from {
        message["from"] = json!(from);
    }
    if let Some(data) = data {
        message["data"] = data;
    }
    message
}

/// `ROOM_NAME`: 128 bits of a hash, as 22 characters.
pub(super) fn is_room(name: &str) -> bool {
    let fits = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
    name.len() == 22 && name.bytes().all(fits)
}

fn read(text: &str) -> Done<Option<Said>> {
    if js::length(text) > MAX_MESSAGE {
        return Ok(None);
    }
    let said = match js::parse(text) {
        Ok(said) => said,
        Err(Unparsed::Odd(_)) => return Ok(None),
        Err(Unparsed::Unported(why)) => return Err(Stop::Unported(why)),
    };
    let to = match said.get("to") {
        None => Some(None),
        Some(to) => to.as_str().map(|to| Some(to.to_string())),
    };
    let kind = said.get("type").and_then(Value::as_str);
    let data = said.get("data");
    Ok(match (kind, to) {
        (Some("host"), _) => {
            let secret = said.get("secret").and_then(Value::as_str);
            secret.map(|secret| Said::Host {
                secret: secret.into(),
            })
        }
        (Some("join"), _) => Some(Said::Join),
        (Some(kind @ ("signal" | "relay")), Some(to))
            if kind == "signal" || data.is_some_and(Value::is_string) =>
        {
            Some(Said::Passed {
                to,
                kind: kind.into(),
                data: data.cloned(),
            })
        }
        _ => None,
    })
}

/// `onMessage`: somebody in the room said something.
pub(super) async fn heard(client: Client, told: Told) -> Done<Value> {
    let effects = effects(&client, &told).await?;
    Ok(json!({ "do": "effects", "effects": effects }))
}

async fn effects(client: &Client, told: &Told) -> Done<Vec<Value>> {
    let Told {
        room, seats, from, ..
    } = told;
    let id = from.id.as_str();
    let sent_away = |why: &str| Ok(vec![send(id, json!({ "type": why })), close(id)]);
    // Nothing this room understands: whoever sends it has no business here.
    let Some(said) = read(&told.text)? else {
        return Ok(vec![close(id)]);
    };
    let host = seats.iter().find(|seat| seat.role == Some(Role::Host));
    match said {
        Said::Host { secret } => {
            // One who asks for a seat has none, and a room has one host: who knows its secret.
            let free = from.role.is_none() && host.is_none();
            let hash = json!({ "do": "roomOf", "secret": secret });
            if !free || client.find::<String>(hash).await? != *room {
                return sent_away("refused");
            }
            let ice = client.ask(json!({ "do": "ice" })).await;
            Ok(vec![
                json!({ "do": "seat", "id": id, "role": "host" }),
                send(id, json!({ "type": "hosting", "ice": ice })),
            ])
        }
        Said::Join => {
            if from.role.is_some() {
                return Ok(vec![close(id)]);
            }
            let Some(host) = host else {
                return sent_away("nobody");
            };
            let guests = seats.iter().filter(|seat| seat.role == Some(Role::Guest));
            if guests.count() >= MAX_GUESTS {
                return sent_away("full");
            }
            let ice = client.ask(json!({ "do": "ice" })).await;
            Ok(vec![
                json!({ "do": "seat", "id": id, "role": "guest" }),
                send(id, json!({ "type": "joining", "ice": ice })),
                send(
                    &host.id,
                    json!({ "type": "joined", "peer": id, "ice": ice }),
                ),
            ])
        }
        // The handshake of two browsers, and what two say that found no direct way: between a
        // guest and the host only, never guest to guest.
        Said::Passed { to, kind, data } => Ok(match from.role {
            Some(Role::Guest) => host
                .map(|host| send(&host.id, passed(&kind, Some(id), data)))
                .into_iter()
                .collect(),
            Some(Role::Host) => {
                let named =
                    |seat: &&Seat| seat.role == Some(Role::Guest) && Some(&seat.id) == to.as_ref();
                let guest = seats.iter().find(named);
                guest
                    .map(|guest| send(&guest.id, passed(&kind, None, data)))
                    .into_iter()
                    .collect()
            }
            None => vec![close(id)],
        }),
    }
}

/// `onClose`: somebody's connection to the room is gone. `seats`: who is still there.
pub(super) fn left(seats: &[Seat], gone: &Seat) -> Value {
    let host = seats.iter().find(|seat| seat.role == Some(Role::Host));
    match (gone.role, host) {
        // Without its host a session is over, and nobody waits in a room without one.
        (Some(Role::Host), _) => {
            let others = seats.iter().filter(|seat| seat.id != gone.id);
            others
                .flat_map(|seat| [send(&seat.id, json!({ "type": "ended" })), close(&seat.id)])
                .collect()
        }
        (Some(Role::Guest), Some(host)) => {
            json!([send(&host.id, json!({ "type": "left", "peer": gone.id }))])
        }
        _ => json!([]),
    }
}
