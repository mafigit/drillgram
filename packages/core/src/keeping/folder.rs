//! The server in a folder of the device (`folderServer`, apps/web lib/folderServer.ts, J71): each
//! workspace is a file, `<id>.drillgram.json`, and the files are the truth: what another program
//! writes there (git, a sync tool) is what is answered.
//!
//! Entries are counted by number, only forward. A file that grows is its log going on. A file
//! written anew from outside (shorter, or with other entries) is a log that starts again: a
//! "cleared" entry, then the file's entries, numbered after what was there. The client keeps how
//! far each file was counted ([`Counted`]) and the marks of Home (J132) in notes of its own, not in
//! the folder: another program that keeps the folder in step keeps the diagrams, not who looked at
//! them.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::file::{SUFFIX, read_in_folder, stem, written_in_folder};
use super::{
    LONG_AGO, Request, Taken, Wanted, answer, begun, id_of, missed, moment, name_of, no_name,
    no_star, not_there, number, opened_now, refused, sent, star_of, taken,
};
use crate::steps::{Client, Done, Stop};
use crate::workspace_file::{Unread, WorkspaceFile};

/// A file is looked up and read so often while another program writes it anew: a probe that wrote
/// one 400 times and read it meanwhile failed at most twice in a row (2026-12-03).
const READ_TRIES: usize = 5;

/// How far a file was counted: the number of its "cleared" entry (0: none) and the ids after it.
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Counted {
    id: String,
    start: f64,
    ids: Vec<String>,
}

impl Counted {
    fn head(&self) -> f64 {
        self.start + self.ids.len() as f64
    }

    /// The id of the entry of this number, where the file holds one.
    fn id_at(&self, seq: f64) -> Option<&str> {
        if seq <= self.start {
            return None;
        }
        self.ids
            .get((seq - self.start - 1.0) as usize)
            .map(String::as_str)
    }

    fn as_json(&self) -> Value {
        json!({ "id": self.id, "start": number(self.start), "ids": self.ids })
    }
}

fn ids_of(entries: &[Value]) -> Vec<String> {
    let id = |entry| id_of(entry).unwrap_or_default().to_string();
    entries.iter().map(id).collect()
}

/// What a look at a file in the folder found.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Found {
    /// The folder has no such file.
    Missing,
    /// It has, and the file did not read: another program is writing it anew.
    Busy,
    Text(String),
}

/// What reading a workspace's file gave.
enum Read {
    Missing,
    /// A file that is no workspace, in words fit to be shown.
    NoWorkspace(String),
    /// And whether it is kept whole (`readFolderFile`).
    Workspace(WorkspaceFile, bool),
}

/// The marks of Home on every workspace, by id.
type Marks = Map<String, Value>;

fn mark<'a>(marks: &'a Marks, id: &str, what: &str) -> Option<&'a Value> {
    marks.get(id)?.get(what)
}

fn set_mark(marks: &mut Marks, id: &str, what: &str, to: Value) {
    match marks.get_mut(id) {
        Some(Value::Object(mark)) => {
            mark.insert(what.into(), to);
        }
        _ => {
            marks.insert(id.into(), json!({ what: to }));
        }
    }
}

fn view(id: &str, name: &str, counted: &Counted, marks: &Marks) -> Value {
    json!({
        "id": id,
        "name": name,
        "role": "owner",
        "head": number(counted.head()),
        "createdAt": mark(marks, id, "created").unwrap_or(&json!(LONG_AGO)),
        "openedAt": mark(marks, id, "opened"),
        "starred": mark(marks, id, "starred") == Some(&Value::Bool(true)),
    })
}

struct Folder<'a>(&'a Client);

impl Folder<'_> {
    /// `textIn`: the text of a file; none when the folder has no such file.
    async fn text(&self, id: &str) -> Done<Option<String>> {
        for _ in 0..READ_TRIES {
            let step = json!({ "do": "readFile", "file": format!("{id}{SUFFIX}") });
            match self.0.find(step).await? {
                Found::Missing => return Ok(None),
                Found::Text(text) => return Ok(Some(text)),
                Found::Busy => {}
            }
        }
        Err(Stop::Failed)
    }

    async fn read(&self, id: &str) -> Done<Read> {
        let Some(text) = self.text(id).await? else {
            return Ok(Read::Missing);
        };
        match read_in_folder(&text) {
            Ok((file, whole)) => Ok(Read::Workspace(file, whole)),
            Err(Unread::Refused(why)) => Ok(Read::NoWorkspace(why)),
            Err(Unread::Unported(why)) => Err(Stop::Unported(why)),
        }
    }

    async fn write(&self, id: &str, name: &str, entries: &[Value], whole: bool) -> Done<()> {
        self.put(id, name, entries, whole, false).await
    }

    async fn put(
        &self,
        id: &str,
        name: &str,
        entries: &[Value],
        whole: bool,
        create: bool,
    ) -> Done<()> {
        let file = format!("{id}{SUFFIX}");
        let text = written_in_folder(name, entries, whole).map_err(|_| Stop::Failed)?;
        self.0
            .ask(json!({ "do": "writeFile", "file": file, "text": text, "create": create }))
            .await;
        Ok(())
    }

    async fn count(&self, counted: &Counted) {
        self.0
            .ask(json!({ "do": "count", "id": counted.id, "counted": counted.as_json() }))
            .await;
    }

    /// `countFile`: how far the file is counted now: on from before, or again after a "cleared".
    async fn counted(&self, id: &str, entries: &[Value]) -> Done<Counted> {
        let known: Option<Counted> = self.0.find(json!({ "do": "counted", "id": id })).await?;
        let ids = ids_of(entries);
        let start = match &known {
            None => 0.0,
            // The ids known begin those found: the file only grew.
            Some(known) if ids.starts_with(&known.ids) => {
                if ids.len() == known.ids.len() {
                    return Ok(known.clone());
                }
                known.start
            }
            Some(known) => known.head() + 1.0,
        };
        let next = Counted {
            id: id.to_string(),
            start,
            ids,
        };
        self.count(&next).await;
        Ok(next)
    }

    async fn marks(&self) -> Done<Marks> {
        let marks: Option<Marks> = self.0.find(json!({ "do": "marks" })).await?;
        Ok(marks.unwrap_or_default())
    }

    async fn keep_marks(&self, marks: Marks) {
        self.0
            .ask(json!({ "do": "keepMarks", "marks": marks }))
            .await;
    }

    async fn list(&self, now: f64) -> Done<Value> {
        let mut marks = self.marks().await?;
        // A file put into the folder from outside was made, for all that is known, when it was
        // first seen.
        let mut seen = false;
        let mut all: Vec<(String, String, Value)> = Vec::new();
        let mut unread = Vec::new();
        let files: Vec<String> = self.0.find(json!({ "do": "files" })).await?;
        for file in &files {
            let Some(id) = file.strip_suffix(SUFFIX) else {
                continue;
            };
            let file = match self.read(id).await {
                Ok(Read::Workspace(file, _)) => file,
                Ok(Read::Missing) => continue,
                // One of a later version, a damaged one, or one the core cannot read hides no other: it is
                // said beside the list.
                Ok(Read::NoWorkspace(why)) | Err(Stop::Unported(why)) => {
                    unread.push(json!({ "file": file, "why": why }));
                    continue;
                }
                Err(why) => return Err(why),
            };
            let made = mark(&marks, id, "created").and_then(Value::as_str);
            if made.is_none_or(str::is_empty) {
                set_mark(&mut marks, id, "created", json!(moment(now)?));
                seen = true;
            }
            let counted = self.counted(id, &file.entries).await?;
            let view = view(id, &file.name, &counted, &marks);
            all.push((file.name, id.to_string(), view));
        }
        if seen {
            self.keep_marks(marks).await;
        }
        // By name, then by id, as the reader's language has it: only the client knows that.
        if all.len() > 1 {
            let names: Vec<&String> = all.iter().map(|(name, _, _)| name).collect();
            let ids: Vec<&String> = all.iter().map(|(_, id, _)| id).collect();
            let names: Vec<f64> = self.ranked(&names).await?;
            let ids: Vec<f64> = self.ranked(&ids).await?;
            let mut order: Vec<usize> = (0..all.len()).collect();
            order.sort_by(|&a, &b| {
                let by_name = names[a].total_cmp(&names[b]);
                by_name.then(ids[a].total_cmp(&ids[b]))
            });
            all = order
                .into_iter()
                .map(|at| std::mem::take(&mut all[at]))
                .collect();
        }
        let views = all.into_iter().map(|(_, _, view)| view).collect();
        let mut answer = answer(200, Value::Array(views));
        if !unread.is_empty() {
            answer["unread"] = Value::Array(unread);
        }
        Ok(answer)
    }

    async fn ranked(&self, texts: &[&String]) -> Done<Vec<f64>> {
        super::home::ranked(self.0, texts, "plain").await
    }

    async fn create(&self, request: Request, now: f64) -> Done<Value> {
        let Some(name) = name_of(&request.body) else {
            return Ok(no_name());
        };
        let stem = stem(&name);
        let mut id = stem.clone();
        for n in 2.. {
            match self.text(&id).await {
                Ok(None) => break,
                // A file that is no workspace, or does not read, has the name all the same.
                Ok(Some(_)) | Err(Stop::Failed) => id = format!("{stem}-{n}"),
                Err(why) => return Err(why),
            }
        }
        self.put(&id, &name, &[], false, true).await?;
        let counted = Counted {
            id: id.clone(),
            start: 0.0,
            ids: Vec::new(),
        };
        self.count(&counted).await;
        // A file of that name gone from outside left its marks: the new one starts without them.
        let mut marks = self.marks().await?;
        marks.shift_remove(&id);
        marks.insert(id.clone(), json!({ "created": moment(now)? }));
        let view = view(&id, &name, &counted, &marks);
        self.keep_marks(marks).await;
        Ok(answer(201, view))
    }

    async fn append(
        &self,
        request: &Request,
        (file, whole): (WorkspaceFile, bool),
        counted: Counted,
    ) -> Done<Value> {
        let sent = sent(&request.body)?;
        let head = counted.head();
        let held: Option<Vec<Option<&str>>> = (head != sent.after).then(|| {
            // The ids of the entries after `after`, up to as many as were sent; the entry numbered
            // `start` is the "cleared" one.
            let most = (sent.entries.len() as f64).min(head - sent.after);
            let mut seqs = Vec::new();
            while (seqs.len() as f64) < most.trunc() {
                seqs.push(counted.id_at(sent.after + 1.0 + seqs.len() as f64));
            }
            seqs
        });
        let (from, new_head) = match taken(&sent, head, held.as_deref()) {
            Taken::Missed => return Ok(missed(head)),
            Taken::From { held, head } => (held, head),
        };
        if from < sent.entries.len() {
            let mut all = file.entries;
            all.extend_from_slice(&sent.entries[from..]);
            self.write(&request.id, &file.name, &all, whole).await?;
            self.count(&Counted {
                ids: ids_of(&all),
                ..counted
            })
            .await;
        }
        Ok(answer(200, json!({ "head": number(new_head) })))
    }
}

/// The log of a file: the "cleared" it was counted after, then its entries.
fn log_after(file: WorkspaceFile, counted: &Counted, after: f64) -> Value {
    let mut entries = Vec::new();
    if counted.start > after {
        entries.push(json!({ "seq": number(counted.start), "entry": { "type": "cleared" } }));
    }
    for (at, entry) in file.entries.into_iter().enumerate() {
        let seq = counted.start + 1.0 + at as f64;
        if seq > after {
            entries.push(json!({ "seq": number(seq), "entry": entry }));
        }
    }
    json!({ "head": number(counted.head()), "entries": entries })
}

pub(super) async fn answered(client: &Client, request: Request) -> Done<Value> {
    let folder = Folder(client);
    // One piece of work at a time, of all who have the folder open here.
    let now = begun(client, true).await?;
    match request.wanted {
        Wanted::List => return folder.list(now).await,
        Wanted::Create => return folder.create(request, now).await,
        _ => {}
    }
    let id = request.id.as_str();
    let (file, whole) = match folder.read(id).await? {
        Read::Missing => return Ok(not_there()),
        Read::NoWorkspace(why) => return Ok(refused(422, &why)),
        Read::Workspace(file, whole) => (file, whole),
    };
    let counted = folder.counted(id, &file.entries).await?;
    match request.wanted {
        Wanted::Rename => {
            let Some(name) = name_of(&request.body) else {
                return Ok(no_name());
            };
            folder.write(id, &name, &file.entries, whole).await?;
            Ok(answer(
                200,
                view(id, &name, &counted, &folder.marks().await?),
            ))
        }
        Wanted::Remove => {
            let step = json!({ "do": "removeFile", "file": format!("{id}{SUFFIX}") });
            client.ask(step).await;
            client
                .ask(json!({ "do": "count", "id": id, "counted": null }))
                .await;
            let mut marks = folder.marks().await?;
            marks.shift_remove(id);
            folder.keep_marks(marks).await;
            Ok(json!({ "do": "answer", "status": 204 }))
        }
        Wanted::Opened => {
            let mut marks = folder.marks().await?;
            let others = marks.values().filter_map(|mark| mark.get("opened"));
            let opened = json!(opened_now(others, now)?);
            set_mark(&mut marks, id, "opened", opened.clone());
            folder.keep_marks(marks).await;
            Ok(answer(200, json!({ "openedAt": opened })))
        }
        Wanted::Starred => {
            let Some(starred) = star_of(&request.body) else {
                return Ok(no_star());
            };
            let mut marks = folder.marks().await?;
            set_mark(&mut marks, id, "starred", json!(starred));
            folder.keep_marks(marks).await;
            Ok(answer(200, json!({ "starred": starred })))
        }
        Wanted::Read => Ok(answer(200, log_after(file, &counted, request.after))),
        Wanted::Append => folder.append(&request, (file, whole), counted).await,
        // The file keeps its name and loses its entries; the count goes on after a "cleared".
        Wanted::Clear => {
            folder.write(id, &file.name, &[], whole).await?;
            let next = Counted {
                id: id.to_string(),
                start: counted.head() + 1.0,
                ids: Vec::new(),
            };
            folder.count(&next).await;
            Ok(answer(200, json!({ "head": number(next.start) })))
        }
        Wanted::Session | Wanted::List | Wanted::Create => unreachable!("answered before"),
    }
}
