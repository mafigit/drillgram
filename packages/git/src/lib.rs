//! One file of a git repository over SSH: read it with the commit it is of, write it as one commit and
//! push that. Nothing else of git: one branch, no history, no force. docs/agents/git.md says why.
//!
//! The caller gives the stream of bytes to the server, the time, and what waits too long (it drops the
//! future), and signs with the private key, which is never in here.
mod pack;
mod place;
mod ssh;
mod sync;
mod tree;
#[cfg(target_arch = "wasm32")]
mod wasm;
mod wire;

// The tests in here use the same server as those beside, which knows the crate by its name.
#[cfg(test)]
extern crate self as drillgram_git;
#[cfg(test)]
mod counted;
#[cfg(test)]
#[path = "../tests/support/mod.rs"]
mod support;

pub use place::{Author, Place};
pub use ssh::{Key, Session};
pub use sync::{Change, Held, Limits, Pushed, fetch, push, tip};

/// The name git gives an object: the SHA-1 of what it holds.
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Id(pub [u8; 20]);

impl Id {
    fn parse(hex: &[u8]) -> Option<Id> {
        let mut id = [0; 20];
        if hex.len() != 40 || !hex.iter().all(u8::is_ascii_hexdigit) {
            return None;
        }
        for (byte, two) in id.iter_mut().zip(hex.chunks(2)) {
            *byte = u8::from_str_radix(std::str::from_utf8(two).ok()?, 16).ok()?;
        }
        Some(Id(id))
    }
}

impl std::fmt::Display for Id {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.0.iter().try_for_each(|b| write!(f, "{b:02x}"))
    }
}

impl std::fmt::Debug for Id {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self}")
    }
}

/// Why it did not work. What a server's rules say no to is no failure but `Pushed::Refused`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fail {
    /// The server showed a host key that is not the one accepted, or none was accepted yet. `seen` is its
    /// fingerprint ("SHA256:…"), for a person to compare. Nothing was signed or sent.
    HostKey { seen: String },
    /// The server knows the key of the one who connects not, or not for this user.
    /// `said`: its words, where it had any.
    NotLetIn { said: String },
    /// The caller did not sign.
    Sign(String),
    /// The connection could not be made or went.
    Connection(String),
    /// The server ended the command early: no such repository, no rights. `said`: its words.
    Ended { said: String, exit: Option<u32> },
    /// The repository has branches, and this one is not among them.
    NoBranch(String),
    /// At the file's path is a folder, a link or a submodule, or a part of the path is no folder.
    NotAFile(String),
    /// The repository has a submodule, at this path.
    Submodule(String),
    /// More than the caller lets in: `what` names it.
    TooLarge { what: String, limit: usize },
    /// Not a name git or a server takes: `what` it is the name of.
    Name { what: &'static str, name: String },
    /// The server said what this does not understand, or its own error.
    Git(String),
    /// The commit went out and no answer came: it may be there or not. `tip` tells, on a new connection.
    Unsure { commit: Id },
}

impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for Fail {}
