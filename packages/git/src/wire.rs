//! What git says over there: lines with their length before them, first where the branches are.
//! The protocol's version 0, which every server speaks.
use crate::ssh::{Running, Session, hear};
use crate::{Fail, Id, Place};

pub const AGENT: &str = concat!("agent=drillgram/", env!("CARGO_PKG_VERSION"));

/// A line as it is sent.
pub fn line(text: &str) -> Vec<u8> {
    format!("{:04x}{text}", text.len() + 4).into_bytes()
}

/// The next line; none is a pause.
pub async fn next(from: &mut Running<'_>) -> Result<Option<Vec<u8>>, Fail> {
    let len = from.take(4).await?;
    let digits = len.iter().all(u8::is_ascii_hexdigit);
    match std::str::from_utf8(&len)
        .ok()
        .filter(|_| digits)
        .and_then(|len| usize::from_str_radix(len, 16).ok())
    {
        Some(0) => Ok(None),
        Some(len @ 4..=65520) => {
            let line = from.take(len - 4).await?;
            match line.strip_prefix(b"ERR ") {
                Some(why) => Err(Fail::Git(crate::ssh::heard(why))),
                None => Ok(Some(line)),
            }
        }
        _ => Err(unexpected(&len)),
    }
}

pub fn unexpected(said: &[u8]) -> Fail {
    let start = &said[..said.len().min(80)];
    Fail::Git(format!(
        "not understood: {:?}",
        String::from_utf8_lossy(start)
    ))
}

/// Of a line with a band before it: what is for us. The server's words to a person go to `words`.
pub async fn banded(from: &mut Running<'_>, words: &mut Vec<u8>) -> Result<Option<Vec<u8>>, Fail> {
    while let Some(line) = next(from).await? {
        match line.split_first() {
            Some((1, data)) => return Ok(Some(data.to_vec())),
            Some((2, said)) => hear(words, said),
            Some((3, why)) => return Err(Fail::Git(crate::ssh::heard(why))),
            _ => return Err(unexpected(&line)),
        }
    }
    Ok(None)
}

/// Git's part of a fetch or a push over there, after it has said where the branch is.
pub struct Talk<'a> {
    pub running: Running<'a>,
    pub tip: Option<Id>,
    /// Whether the repository has any branch or tag.
    pub any: bool,
    can: Vec<String>,
}

pub fn branch(place: &Place) -> String {
    format!("refs/heads/{}", place.branch)
}

impl<'a> Talk<'a> {
    /// `command`: git-upload-pack to fetch, git-receive-pack to push.
    pub async fn open(
        session: &'a Session,
        command: &str,
        place: &Place,
    ) -> Result<Talk<'a>, Fail> {
        // One word to a shell, whatever is in it.
        let quoted = place.repository.replace('\'', "'\\''");
        let running = session.run(&format!("{command} '{quoted}'")).await?;
        let mut talk = Talk {
            running,
            tip: None,
            any: false,
            can: vec![],
        };
        match talk.listen(&branch(place)).await {
            Ok(()) => Ok(talk),
            Err(why) => {
                talk.running.close().await;
                Err(why)
            }
        }
    }

    /// What it says first: every branch, and what it can do.
    async fn listen(&mut self, ours: &str) -> Result<(), Fail> {
        let mut first = true;
        while let Some(line) = next(&mut self.running).await? {
            let line = line.strip_suffix(b"\n").unwrap_or(&line);
            if line.starts_with(b"shallow ") {
                continue;
            }
            let mut parts = line.splitn(2, |byte| *byte == 0);
            let (told, can) = (
                parts.next().unwrap_or_default(),
                parts.next().unwrap_or_default(),
            );
            if std::mem::take(&mut first) {
                self.can = String::from_utf8_lossy(can)
                    .split_whitespace()
                    .map(String::from)
                    .collect();
                if self
                    .can
                    .iter()
                    .any(|can| can.starts_with("object-format=") && can != "object-format=sha1")
                {
                    return Err(Fail::Git(
                        "this repository names what it holds by SHA-256, which is not read here"
                            .into(),
                    ));
                }
            }
            let id = told.get(..40).and_then(Id::parse);
            let (Some(id), Some((b' ', name))) =
                (id, told.get(40..).and_then(|rest| rest.split_first()))
            else {
                return Err(unexpected(line));
            };
            // An empty repository says what it can do in a line of its own.
            self.any |= name != b"capabilities^{}";
            if name == ours.as_bytes() {
                self.tip = Some(id);
            }
        }
        Ok(())
    }

    pub fn can(&self, what: &str) -> bool {
        self.can.iter().any(|can| can == what)
    }

    pub fn needs(&self, needs: &[&str]) -> Result<(), Fail> {
        match needs.iter().find(|what| !self.can(what)) {
            Some(what) => Err(Fail::Git(format!("this server does not know {what}"))),
            None => Ok(()),
        }
    }

    /// Asks for nothing more: it ends in peace.
    pub async fn leave(mut self) {
        self.running.write(b"0000".to_vec()).await;
        self.running.close().await;
    }
}
