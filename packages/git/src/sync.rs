//! Fetch and push.
use crate::{Author, Fail, Id, Place, Session};

/// How much is let in, in bytes as they lie unpacked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// The file, read or written.
    pub file: usize,
    /// All files of the commit together: git sends them all, and they are in memory while they are read.
    pub all: usize,
}

impl Default for Limits {
    fn default() -> Limits {
        Limits {
            file: 32 << 20,
            all: 256 << 20,
        }
    }
}

/// What was fetched: the file, and of the commit what the next one needs.
pub struct Held {}

impl Held {
    /// The branch's newest commit; none in an empty repository.
    pub fn commit(&self) -> Option<Id> {
        todo!()
    }

    /// The file; none where the commit has none at its path.
    pub fn file(&self) -> Option<&[u8]> {
        todo!()
    }
}

/// The file as it is to be, and what the commit says.
pub struct Change<'a> {
    pub file: &'a [u8],
    pub author: &'a Author,
    pub message: &'a str,
    /// Seconds since 1970, written as UTC.
    pub when: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Pushed {
    Done(Id),
    /// The file is so already: no commit was made and nobody asked.
    Same,
    /// The branch is at another commit than the one held (`now`; none: it is gone). Fetch, bring the two
    /// together, push again.
    MovedOn {
        now: Option<Id>,
    },
    /// The server's rules say no (a protected branch, a hook, a key that may only read): again does not help.
    Refused {
        why: String,
        words: String,
    },
}

/// Where the branch is, without fetching anything. None in an empty repository.
pub async fn tip(session: &Session, place: &Place) -> Result<Option<Id>, Fail> {
    let _ = (session, place);
    todo!()
}

/// The branch's newest commit and the file in it. `held`: what is here from before, so that only what is new
/// comes; of another place it is left aside.
pub async fn fetch(
    session: &Session,
    place: &Place,
    held: Option<Held>,
    limits: Limits,
) -> Result<Held, Fail> {
    let _ = (session, place, held, limits);
    todo!()
}

/// One commit with the file as `change` has it, on top of the one held, pushed. Never forced: the branch moves
/// only from the commit held. Done, `held` is at the new one.
pub async fn push(session: &Session, held: &mut Held, change: &Change<'_>) -> Result<Pushed, Fail> {
    let _ = (session, held, change);
    todo!()
}
