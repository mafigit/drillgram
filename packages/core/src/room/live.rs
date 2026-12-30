//! Being in the room of a workspace (apps/web collab/live.ts, J134): entered as the workspace is
//! opened, entered again when the connection to it is lost, a little later each time.

use serde_json::{Value, json};

use super::mesh::Mesh;
use super::{Desk, Input, WORD_EVERY, Wait, later};
use crate::js::{self, Unparsed};

/// How the room says that this user may not be in it (any more): no member, or no workspace.
const GONE: u16 = 4404;

pub(super) struct Live {
    pub mesh: Mesh,
    socket: u64,
    stopped: bool,
    attempt: i32,
    /// What this client has selected: said again in a room entered anew.
    mine: Option<Value>,
    /// This user's role as this client knows it: the room says it changed only to who is in it.
    role: Option<String>,
}

impl Live {
    pub fn open(desk: &mut Desk, role: Option<String>) -> Self {
        let mut live = Live {
            mesh: Mesh::new(0),
            socket: 0,
            stopped: false,
            attempt: 0,
            mine: None,
            role,
        };
        live.enter(desk);
        live
    }

    fn enter(&mut self, desk: &mut Desk) {
        self.socket = desk.number();
        desk.put(
            json!({ "do": "dial", "socket": self.socket, "word": "ping", "every": WORD_EVERY }),
        );
        desk.state("starting");
        self.mesh = Mesh::new(self.socket);
        self.mesh.select(desk, self.mine.clone());
    }

    pub fn given(&mut self, desk: &mut Desk, input: Input) {
        match input {
            Input::Heard { socket, text } if socket == self.socket => self.heard(desk, &text),
            Input::HungUp { socket, code } if socket == self.socket => self.hung_up(desk, code),
            Input::Connected { way } => self.mesh.connected(desk, way),
            Input::NoWay { way } => self.mesh.no_way(desk, way),
            Input::Disconnected { way } => self.mesh.disconnected(desk, way),
            Input::Arrived { way, text } => self.mesh.arrived(desk, way, &text),
            Input::Point { at } => self.mesh.point(desk, at),
            Input::Select { selection } => {
                self.mine = selection.clone();
                self.mesh.select(desk, selection);
            }
            Input::Entries { after, entries } => self.mesh.entries(desk, after, entries),
            Input::Stop => {
                self.stopped = true;
                self.mesh.close(desk);
                desk.hang_up(self.socket);
                desk.state("off");
                desk.nobody();
            }
            _ => {}
        }
    }

    pub fn waited(&mut self, desk: &mut Desk, wait: Wait) {
        match wait {
            Wait::Pointer { way, who } => self.mesh.waited(desk, way, &who),
            Wait::Silence { seat } => self.mesh.silent(desk, &seat),
            Wait::LetGo { seat } => self.mesh.let_go(desk, &seat),
            Wait::Again if !self.stopped => self.enter(desk),
            _ => {}
        }
    }

    fn heard(&mut self, desk: &mut Desk, text: &str) {
        let message = match js::parse(text) {
            Ok(message) => message,
            // "pong", and what is no message of the room.
            Err(Unparsed::Odd(_)) => return,
            Err(Unparsed::Unported(why)) => {
                return desk.put(json!({ "do": "unported", "why": why }));
            }
        };
        let entered = self.mesh.heard(desk, message);
        // Who is there was said: this client is in.
        if desk.said("people") {
            desk.state("on");
            self.attempt = 0;
        }
        // From here on it hears what the log keeps; what was kept before, nobody says again.
        if entered {
            desk.put(json!({ "do": "entered" }));
        }
        // A role that was changed while this client was out is said now.
        if let Some(now) = self.mesh.role().map(String::from) {
            let before = self.role.replace(now.clone());
            if entered && before.is_some_and(|before| before != now) {
                desk.put(json!({ "do": "role", "role": now }));
            }
        }
    }

    fn hung_up(&mut self, desk: &mut Desk, code: Option<u16>) {
        self.mesh.close(desk);
        if self.stopped {
            return;
        }
        desk.nobody();
        if code == Some(GONE) {
            self.stopped = true;
            desk.state("off");
            return desk.put(json!({ "do": "role" }));
        }
        // The server let go (a new version of it, the network): in again.
        desk.state("starting");
        desk.wait(later(self.attempt), Wait::Again);
        self.attempt += 1;
    }
}
