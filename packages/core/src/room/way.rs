//! The way between two of a room: a direct connection the client makes, or through the room on
//! the server (apps/web collab/frames.ts, relay.ts, and what peer.ts does with a message).
//!
//! What is said goes as frames, each small enough for any connection: all but the last begin with
//! "+", the last one with ".". The connection keeps their order. Through the room, a pointer goes
//! a few times a second, and what is said by a link is sealed by the client with the link's key.

use std::collections::{HashMap, VecDeque};

use serde_json::{Value, json};

use super::{Desk, Wait};
use crate::js::{self, Unparsed};

/// Characters of a frame, as JavaScript counts them. One can be three bytes on the wire: well
/// under 16 KiB either way.
const FRAME: usize = 4000;
/// No message of a session is longer: a change log of a thousand large changes is far below.
const MAX_MESSAGE: i64 = 64_000_000;
/// Through the server a pointer is said so often at most, in milliseconds.
const POINTER_EVERY: f64 = 200.0;

/// A message as the frames that carry it, none of which cuts a character in two.
fn frames(text: &str, size: usize) -> Vec<String> {
    let mut made = Vec::new();
    let mut left = js::length(text);
    let mut rest = text;
    while left > size {
        let mut length = 0;
        let mut end = 0;
        for (at, c) in rest.char_indices() {
            if length + c.len_utf16() > size {
                break;
            }
            length += c.len_utf16();
            end = at + c.len_utf8();
        }
        let (frame, more) = rest.split_at(end);
        made.push(format!("+{frame}"));
        rest = more;
        left -= length;
    }
    made.push(format!(".{rest}"));
    made
}

/// Takes frames as they arrive and gives a message back with its last one. One that grows beyond
/// `MAX_MESSAGE` is dropped whole: nobody at the other end can fill this client's memory.
struct Joiner {
    parts: String,
    length: i64,
    most: i64,
}

impl Joiner {
    fn new(most: i64) -> Self {
        Joiner {
            parts: String::new(),
            length: 0,
            most,
        }
    }

    fn take(&mut self, frame: &str) -> Option<String> {
        let mut chars = frame.chars();
        let first = chars.next();
        self.length += js::length(frame) as i64 - 1;
        if self.length <= self.most {
            // Of a first character of two halves one stays, and no JSON has half a one.
            if first.is_some_and(|c| c.len_utf16() == 2) {
                self.parts.push('\u{FFFD}');
            }
            self.parts.push_str(chars.as_str());
        }
        if first != Some('.') {
            return None;
        }
        let whole = std::mem::take(&mut self.parts);
        let fits = self.length <= self.most;
        self.length = 0;
        fits.then_some(whole)
    }
}

/// A pointer that waits for its turn, and the wait that says when it is.
struct Held {
    message: Value,
    wait: u64,
}

/// What came through the room: open, or on its way through the client that unseals it.
struct Piece {
    number: u64,
    text: Option<Option<String>>,
}

/// The way through the room.
struct Relay {
    /// Whom the room passes it on to: a seat; none from a guest, whose words all go to the host.
    to: Option<String>,
    /// The socket of the room it goes through.
    socket: u64,
    sealed: bool,
    /// When the pointer of each person was said last, and what waits to be said of it.
    last: HashMap<String, f64>,
    held: HashMap<String, Held>,
    pieces: VecDeque<Piece>,
    /// No more to say: closed here. Gone: the other side is, nothing arrives or leaves any more.
    closed: bool,
    gone: bool,
    ended: bool,
    /// The piece that was being opened as it was closed here: the web app takes that one still.
    opening: Option<u64>,
}

/// A connection to one other browser: messages there and back, in order, none lost.
pub(super) struct Way {
    pub number: u64,
    join: Joiner,
    relay: Option<Relay>,
}

/// What a way gives next.
pub(super) enum Heard {
    Message(Value),
    /// The other side is gone, or the connection is. Not after [`Way::close`].
    Gone,
}

fn is_pointer(message: &Value) -> bool {
    message.get("t").and_then(Value::as_str) == Some("pointer")
}

impl Way {
    pub fn direct(number: u64) -> Self {
        Way {
            number,
            join: Joiner::new(MAX_MESSAGE),
            relay: None,
        }
    }

    pub fn relay(number: u64, socket: u64, to: Option<String>, sealed: bool) -> Self {
        let relay = Relay {
            to,
            socket,
            sealed,
            last: HashMap::new(),
            held: HashMap::new(),
            pieces: VecDeque::new(),
            closed: false,
            gone: false,
            ended: false,
            opening: None,
        };
        Way {
            number,
            join: Joiner::new(MAX_MESSAGE),
            relay: Some(relay),
        }
    }

    /// Says something. Through the room, a pointer only a few times a second: of the places it
    /// was at in between the last is said, so that it comes to rest where its owner's did.
    pub fn send(&mut self, desk: &mut Desk, message: Value) {
        if let Some(relay) = &mut self.relay
            && is_pointer(&message)
        {
            let who = message.get("from").and_then(Value::as_str);
            let who = who.unwrap_or_default().to_string();
            if let Some(held) = relay.held.get_mut(&who) {
                held.message = message;
                return;
            }
            let last = relay.last.get(&who).copied();
            let since = desk.now - last.unwrap_or(f64::NEG_INFINITY);
            if since < POINTER_EVERY {
                let wait = desk.wait(
                    POINTER_EVERY - since,
                    Wait::Pointer {
                        way: self.number,
                        who: who.clone(),
                    },
                );
                relay.held.insert(who, Held { message, wait });
                return;
            }
            relay.last.insert(who, desk.now);
        }
        self.say(desk, &message);
    }

    /// The wait of a pointer is over: what is held of it is said.
    pub fn waited(&mut self, desk: &mut Desk, who: &str) {
        let Some(relay) = &mut self.relay else { return };
        if let Some(held) = relay.held.remove(who) {
            relay.last.insert(who.to_string(), desk.now);
            self.say(desk, &held.message);
        }
    }

    fn say(&mut self, desk: &mut Desk, message: &Value) {
        let frames = frames(&js::stringify(message), FRAME);
        let Some(relay) = &self.relay else {
            desk.put(json!({ "do": "say", "way": self.number, "frames": frames }));
            return;
        };
        if relay.closed || relay.gone {
            return;
        }
        for frame in frames {
            let mut message = json!({ "type": "relay" });
            if let Some(to) = &relay.to {
                message["to"] = json!(to);
            }
            message["data"] = json!(frame);
            desk.send(relay.socket, message, relay.sealed);
        }
    }

    /// Closes it here. What was said before is on its way.
    pub fn close(&mut self, desk: &mut Desk) {
        let Some(relay) = &mut self.relay else {
            desk.disconnect(self.number);
            return;
        };
        for (_, held) in relay.held.drain() {
            desk.waits.remove(&held.wait);
        }
        relay.closed = true;
        relay.opening = relay.pieces.front().map(|piece| piece.number);
    }

    /// The room says the other side is gone, or the room is. What came before is taken first: a
    /// goodbye is just ahead of it, and says more.
    pub fn end(&mut self) {
        if let Some(relay) = &mut self.relay {
            relay.gone = true;
        }
    }

    /// What the room passed on from the other side. Sealed, the client is asked to open it.
    pub fn received(&mut self, desk: &mut Desk, data: &str) {
        let number = self.number;
        let Some(relay) = &mut self.relay else { return };
        if relay.gone {
            return;
        }
        let piece = desk.number();
        let text = (!relay.sealed).then(|| Some(data.to_string()));
        if relay.sealed {
            desk.put(json!({ "do": "unseal", "way": number, "piece": piece, "data": data }));
        }
        relay.pieces.push_back(Piece {
            number: piece,
            text,
        });
    }

    /// What the client opened, or none: not sealed with the key of this session.
    pub fn unsealed(&mut self, piece: u64, text: Option<String>) {
        let pieces = self.relay.iter_mut().flat_map(|relay| &mut relay.pieces);
        if let Some(found) = pieces.into_iter().find(|one| one.number == piece) {
            found.text = Some(text);
        }
    }

    /// The next of what arrived through the room, in the order it came.
    pub fn next(&mut self, desk: &mut Desk) -> Option<Heard> {
        loop {
            let relay = self.relay.as_mut()?;
            if relay.pieces.front().is_some_and(|one| one.text.is_some()) {
                let piece = relay.pieces.pop_front()?;
                let taken = !relay.closed || relay.opening == Some(piece.number);
                if let Some(text) = piece.text.flatten().filter(|_| taken)
                    && let Some(message) = self.arrived(desk, &text)
                {
                    return Some(Heard::Message(message));
                }
            } else if relay.gone && !relay.ended && relay.pieces.is_empty() {
                relay.ended = true;
                return (!relay.closed).then_some(Heard::Gone);
            } else {
                return None;
            }
        }
    }

    /// A frame of the other side: the message, with its last one. What is no message is passed
    /// over; what the web app reads and the core cannot is said.
    pub fn arrived(&mut self, desk: &mut Desk, frame: &str) -> Option<Value> {
        match js::parse(&self.join.take(frame)?) {
            Ok(message) => Some(message),
            Err(Unparsed::Odd(_)) => None,
            Err(Unparsed::Unported(why)) => {
                desk.put(json!({ "do": "unported", "why": why }));
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn through(joiner: &mut Joiner, text: &str, size: usize) -> Vec<Option<String>> {
        let frames = frames(text, size);
        frames.iter().map(|frame| joiner.take(frame)).collect()
    }

    #[test]
    fn no_frame_is_too_long_or_cuts_a_character_in_two() {
        assert_eq!(frames("", 4), ["."]);
        assert_eq!(frames("abcd", 4), [".abcd"]);
        assert_eq!(frames("abcde", 4), ["+abcd", ".e"]);
        assert_eq!(frames("a🙂🙂", 4), ["+a🙂", ".🙂"]);
        for size in 2..9 {
            let text = "é🙂a🙂🙂".repeat(7);
            for frame in frames(&text, size) {
                assert!(js::length(&frame) <= size + 1);
            }
            let mut joiner = Joiner::new(1000);
            assert_eq!(through(&mut joiner, &text, size).pop(), Some(Some(text)));
        }
    }

    #[test]
    fn a_message_too_long_is_dropped_whole_and_the_next_one_taken() {
        let mut joiner = Joiner::new(10);
        assert!(
            through(&mut joiner, &"a".repeat(25), 4)
                .iter()
                .all(Option::is_none)
        );
        assert_eq!(
            through(&mut joiner, "0123456789", 4).pop(),
            Some(Some("0123456789".into()))
        );
        assert_eq!(through(&mut joiner, "0123456789x", 4).pop(), Some(None));
        // Counted as JavaScript counts them.
        let ten = "é語ééé🙂🙂é";
        assert_eq!(through(&mut joiner, ten, 4).pop(), Some(Some(ten.into())));
        assert_eq!(
            through(&mut joiner, &format!("{ten}é"), 4).pop(),
            Some(None)
        );
    }
}
