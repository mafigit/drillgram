//! Fetch and push.
use crate::pack::{self, ALL, Kind, Object, Objects};
use crate::ssh::{Session, heard};
use crate::wire::{self, AGENT, Talk, line};
use crate::{Author, Fail, Id, Place, tree};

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
pub struct Held {
    place: Place,
    limits: Limits,
    commit: Option<Id>,
    file: Option<Vec<u8>>,
    /// The commit and all its trees. The other files were let go of.
    objects: Objects,
    /// The branch may be at another commit by what was sent from here, or is known to be: until a push from
    /// this commit got through, one that was sent before it may still arrive.
    unsure: bool,
}

impl Held {
    /// The branch's newest commit; none in an empty repository.
    pub fn commit(&self) -> Option<Id> {
        self.commit
    }

    /// The file; none where the commit has none at its path.
    pub fn file(&self) -> Option<&[u8]> {
        self.file.as_deref()
    }

    /// Of everything that came, what is kept. None: the file is one the server takes to be here already.
    fn keep(
        place: &Place,
        limits: Limits,
        commit: Id,
        mut objects: Objects,
        before: Option<Vec<u8>>,
    ) -> Result<Option<Held>, Fail> {
        let root = tree::of(&objects, commit)?;
        let trees = tree::all(&objects, root)?;
        let file = match tree::find(&objects, root, &place.file)? {
            None => None,
            Some(id) => match objects.remove(&id) {
                Some((Kind::Blob, file)) => Some(file),
                Some(_) => return Err(Fail::Git(format!("{} is no file", place.file))),
                None => match before.filter(|file| pack::id_of(Kind::Blob, file) == id) {
                    Some(file) => Some(file),
                    None => return Ok(None),
                },
            },
        };
        if file.as_ref().is_some_and(|file| file.len() > limits.file) {
            return Err(Fail::TooLarge {
                what: place.file.clone(),
                limit: limits.file,
            });
        }
        objects.retain(|id, _| *id == commit || trees.contains(id));
        objects.shrink_to_fit();
        Ok(Some(Held {
            place: place.clone(),
            limits,
            commit: Some(commit),
            file,
            objects,
            unsure: false,
        }))
    }

    /// The commit with the file as `change` has it, and what is new in it.
    fn next(&self, change: &Change<'_>) -> Result<(Id, Vec<Object>), Fail> {
        let file = (Kind::Blob, change.file.to_vec());
        let root = self
            .commit
            .map(|commit| tree::of(&self.objects, commit))
            .transpose()?;
        let mut new = tree::with_file(
            &self.objects,
            root,
            &self.place.file,
            pack::id_of(file.0, &file.1),
        )?;
        let (kind, tree) = new.last().expect("a path has a part");
        let tree = pack::id_of(*kind, tree);
        let parent = self
            .commit
            .map(|commit| format!("parent {commit}\n"))
            .unwrap_or_default();
        let who = format!(
            "{} <{}> {} +0000",
            change.author.name, change.author.address, change.when
        );
        let message = change.message.trim_end();
        let text = format!("tree {tree}\n{parent}author {who}\ncommitter {who}\n\n{message}\n")
            .into_bytes();
        let id = pack::id_of(Kind::Commit, &text);
        new.extend([file, (Kind::Commit, text)]);
        Ok((id, new))
    }

    fn go_on(&mut self, commit: Id, file: &[u8], new: Vec<Object>) {
        self.commit = Some(commit);
        self.file = Some(file.to_vec());
        self.objects.extend(
            new.into_iter()
                .filter(|(kind, _)| *kind != Kind::Blob)
                .map(|object| (pack::id_of(object.0, &object.1), object)),
        );
        self.unsure = false;
        // The commit before and the trees only it had are of no more use.
        let trees = tree::of(&self.objects, commit).and_then(|root| tree::all(&self.objects, root));
        if let Ok(trees) = trees {
            self.objects
                .retain(|id, _| *id == commit || trees.contains(id));
        }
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
    /// The file is so already: no commit was made. Nobody was asked either, but after a push whose end is not
    /// known, or that came too late: then the branch is still at the commit held.
    Same,
    /// The branch is at another commit than the one held (`now`; none: it is gone). Fetch, bring the two
    /// together, push again. An own push that no answer came to may be in it, under what others pushed since.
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
    let talk = Talk::open(session, "git-upload-pack", place).await?;
    let (tip, any) = (talk.tip, talk.any);
    talk.leave().await;
    match tip {
        None if any => Err(Fail::NoBranch(place.branch.clone())),
        tip => Ok(tip),
    }
}

/// The branch's newest commit and the file in it. `held`: what is here from before, so that only what is new
/// comes; of another place it is left aside. It is gone where this fails.
pub async fn fetch(
    session: &Session,
    place: &Place,
    held: Option<Held>,
    limits: Limits,
) -> Result<Held, Fail> {
    if let Some(held) = held.filter(|held| held.place == *place) {
        match fetch_on(session, place, Some(held), limits).await {
            Ok(Some(held)) => return Ok(held),
            // From commit to commit there may be more than in the last one alone.
            Err(Fail::TooLarge { what, .. }) if what == ALL => {}
            Ok(None) => {}
            Err(why) => return Err(why),
        }
    }
    // The server leaves out what the commit held has, and of that only the one file is still here: when the
    // file is now what another was, all is fetched.
    match fetch_on(session, place, None, limits).await? {
        Some(held) => Ok(held),
        None => Err(Fail::Git(format!("{} did not come", place.file))),
    }
}

async fn fetch_on(
    session: &Session,
    place: &Place,
    held: Option<Held>,
    limits: Limits,
) -> Result<Option<Held>, Fail> {
    let mut talk = Talk::open(session, "git-upload-pack", place).await?;
    let (mut objects, have, before, unsure) = match held {
        Some(held) => (held.objects, held.commit, held.file, held.unsure),
        None => Default::default(),
    };
    let Some(want) = talk.tip.filter(|tip| Some(*tip) != have) else {
        let (tip, any) = (talk.tip, talk.any);
        talk.leave().await;
        let held = match tip {
            Some(commit) => Held::keep(place, limits, commit, objects, before)?,
            None if any => return Err(Fail::NoBranch(place.branch.clone())),
            None => Some(Held {
                place: place.clone(),
                limits,
                commit: None,
                file: None,
                objects: Objects::new(),
                unsure: false,
            }),
        };
        // What was sent from this commit may still arrive.
        return Ok(held.map(|held| Held {
            unsure: unsure && have == tip,
            ..held
        }));
    };
    let pack = pack_of(&mut talk, want, have, limits).await;
    talk.running.close().await;
    pack::read(&pack?, &mut objects, limits.all)?;
    Held::keep(place, limits, want, objects, before)
}

/// The pack with a commit, whole or on top of the one here.
async fn pack_of(
    talk: &mut Talk<'_>,
    want: Id,
    have: Option<Id>,
    limits: Limits,
) -> Result<Vec<u8>, Fail> {
    talk.needs(&["shallow", "side-band-64k", "ofs-delta"])?;
    let mut ask = line(&format!(
        "want {want} side-band-64k ofs-delta no-progress {AGENT}\n"
    ));
    match have {
        // What is here is that commit without those before it. With a depth the server would send every file again.
        Some(have) => ask.extend(line(&format!("shallow {have}\n"))),
        None => ask.extend(line("deepen 1\n")),
    }
    ask.extend(b"0000");
    let from = &mut talk.running;
    from.write(ask).await;
    if have.is_none() {
        while let Some(said) = wire::next(from).await? {
            if !said.starts_with(b"shallow ") && !said.starts_with(b"unshallow ") {
                return Err(wire::unexpected(&said));
            }
        }
    }
    let mut end = have
        .map(|have| line(&format!("have {have}\n")))
        .unwrap_or_default();
    end.extend(line("done\n"));
    from.write(end).await;
    let said = wire::next(from).await?.unwrap_or_default();
    if !said.starts_with(b"NAK") && !said.starts_with(b"ACK ") {
        return Err(wire::unexpected(&said));
    }
    let (mut pack, mut words) = (Vec::<u8>::new(), vec![]);
    while let Some(data) = wire::banded(from, &mut words).await? {
        if pack.len() + data.len() > limits.all || pack.try_reserve(data.len()).is_err() {
            return Err(Fail::TooLarge {
                what: ALL.into(),
                limit: limits.all,
            });
        }
        pack.extend(data);
    }
    // It grew by doubling, and stays while as much again is unpacked.
    pack.shrink_to_fit();
    Ok(pack)
}

/// One commit with the file as `change` has it, on top of the one held, pushed. Never forced: the branch moves
/// only from the commit held. Done, `held` is at the new one.
pub async fn push(session: &Session, held: &mut Held, change: &Change<'_>) -> Result<Pushed, Fail> {
    if change.file.len() > held.limits.file {
        return Err(Fail::TooLarge {
            what: held.place.file.clone(),
            limit: held.limits.file,
        });
    }
    if change.message.contains('\0') {
        return Err(Fail::Name {
            what: "message",
            name: change.message.into(),
        });
    }
    if held.file() == Some(change.file) {
        if held.unsure {
            let now = tip_to_push(session, &held.place).await?;
            if now != held.commit {
                return Ok(Pushed::MovedOn { now });
            }
        }
        return Ok(Pushed::Same);
    }
    let (commit, new) = held.next(change)?;
    let before = held.unsure;
    let mut pushed = send(session, held, commit, &new).await;
    // Refused, it asks once more where the branch is: the words servers refuse with differ, that does not. So
    // too where no answer came, if the connection is still there.
    if matches!(
        pushed,
        Ok(Pushed::Refused { .. }) | Err(Fail::Unsure { .. })
    ) && let Ok(now) = tip_to_push(session, &held.place).await
    {
        if now == Some(commit) {
            pushed = Ok(Pushed::Done(commit));
        } else if now != held.commit {
            pushed = Ok(Pushed::MovedOn { now });
        }
    }
    match &pushed {
        Ok(Pushed::Done(_)) => held.go_on(commit, change.file, new),
        // This one will not arrive. One before it still may.
        Ok(Pushed::Refused { .. }) => held.unsure = before,
        Ok(Pushed::MovedOn { .. }) => held.unsure = true,
        _ => {}
    }
    pushed
}

/// Where the branch is, from the side that is pushed to: a mirror one fetches from may be behind it.
async fn tip_to_push(session: &Session, place: &Place) -> Result<Option<Id>, Fail> {
    let talk = Talk::open(session, "git-receive-pack", place).await?;
    let tip = talk.tip;
    talk.leave().await;
    Ok(tip)
}

/// Marks what is held as unsure before anything goes that may arrive: whoever waits may give up at any time.
async fn send(
    session: &Session,
    held: &mut Held,
    commit: Id,
    new: &[(Kind, Vec<u8>)],
) -> Result<Pushed, Fail> {
    let mut talk = Talk::open(session, "git-receive-pack", &held.place).await?;
    let now = talk.tip;
    if now != held.commit {
        talk.leave().await;
        return Ok(match now == Some(commit) {
            // The same was pushed before, and only the answer did not come.
            true => Pushed::Done(commit),
            false => Pushed::MovedOn { now },
        });
    }
    if let Err(why) = talk.needs(&["report-status", "side-band-64k"]) {
        talk.running.close().await;
        return Err(why);
    }
    let quiet = if talk.can("quiet") { " quiet" } else { "" };
    let branch = wire::branch(&held.place);
    let from = held.commit.unwrap_or(Id([0; 20]));
    let mut order = line(&format!(
        "{from} {commit} {branch}\0report-status side-band-64k{quiet} {AGENT}"
    ));
    order.extend(b"0000");
    order.extend(pack::write(new));
    held.unsure = true;
    let running = &mut talk.running;
    running.write(order).await;
    let (mut report, mut words) = (vec![], vec![]);
    // Where it breaks off, what came before may say enough.
    while let Ok(Some(data)) = wire::banded(running, &mut words).await {
        crate::ssh::hear(&mut report, &data);
    }
    talk.running.close().await;
    let words = heard(&words);
    let refused = |why: &str| {
        Ok(Pushed::Refused {
            why: why.into(),
            words: words.clone(),
        })
    };
    // The report is lines with their length again, inside the band.
    let report = lines(&report);
    let of_branch = |how: &str| {
        report.iter().find_map(|line| {
            line.strip_prefix(&format!("{how} {branch}"))
                .map(str::trim_start)
        })
    };
    if let Some(why) = of_branch("ng") {
        return refused(why);
    }
    match report.iter().find_map(|line| line.strip_prefix("unpack ")) {
        Some("ok") if of_branch("ok") == Some("") => Ok(Pushed::Done(commit)),
        Some(why) if why != "ok" => refused(why),
        _ => Err(Fail::Unsure { commit }),
    }
}

fn lines(mut report: &[u8]) -> Vec<String> {
    let mut lines = vec![];
    while let Some((len, rest)) = report.split_first_chunk::<4>() {
        let len = std::str::from_utf8(len)
            .ok()
            .and_then(|len| usize::from_str_radix(len, 16).ok())
            .and_then(|len| len.checked_sub(4));
        let Some((line, rest)) = len.and_then(|len| rest.split_at_checked(len)) else {
            break;
        };
        lines.push(String::from_utf8_lossy(line).trim_end().to_string());
        report = rest;
    }
    lines
}

#[cfg(test)]
mod tests;
