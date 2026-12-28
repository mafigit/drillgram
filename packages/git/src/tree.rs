//! Git's trees, one for each folder: a file found in them, and written.
use crate::pack::{Kind, Object, Objects, id_of};
use crate::{Fail, Id};
use std::collections::HashSet;

struct Entry {
    mode: Vec<u8>,
    name: Vec<u8>,
    id: Id,
}

const FOLDER: &[u8] = b"40000";

impl Entry {
    fn is_folder(&self) -> bool {
        self.mode == FOLDER
    }
    /// Readable, perhaps a program too: no link, no submodule.
    fn is_file(&self) -> bool {
        self.mode.starts_with(b"100")
    }
}

fn of_kind(objects: &Objects, id: Id, wanted: Kind) -> Result<&[u8], Fail> {
    match objects.get(&id) {
        Some((kind, data)) if *kind == wanted => Ok(data),
        _ => Err(Fail::Git(format!(
            "a {} did not come: {id}",
            format!("{wanted:?}").to_lowercase()
        ))),
    }
}

fn entries(objects: &Objects, tree: Id) -> Result<Vec<Entry>, Fail> {
    let mut rest = of_kind(objects, tree, Kind::Tree)?;
    let mut entries = vec![];
    while !rest.is_empty() {
        let entry = (|| {
            let nul = rest.iter().position(|byte| *byte == 0)?;
            let space = rest[..nul].iter().position(|byte| *byte == b' ')?;
            let id = rest.get(nul + 1..nul + 21)?.try_into().ok()?;
            let entry = Entry {
                mode: rest[..space].to_vec(),
                name: rest[space + 1..nul].to_vec(),
                id: Id(id),
            };
            rest = &rest[nul + 21..];
            Some(entry)
        })();
        entries.push(entry.ok_or_else(|| Fail::Git("a broken tree".into()))?);
    }
    Ok(entries)
}

/// The tree a commit is of.
pub fn of(objects: &Objects, commit: Id) -> Result<Id, Fail> {
    let text = of_kind(objects, commit, Kind::Commit)?;
    text.strip_prefix(b"tree ")
        .and_then(|text| text.get(..40))
        .and_then(Id::parse)
        .ok_or_else(|| Fail::Git("a broken commit".into()))
}

/// All trees from this one down. Fails where one has a submodule.
pub fn all(objects: &Objects, root: Id) -> Result<HashSet<Id>, Fail> {
    let mut seen = HashSet::from([root]);
    let mut to_do = vec![(String::new(), root)];
    while let Some((at, tree)) = to_do.pop() {
        for entry in entries(objects, tree)? {
            let path = || format!("{at}{}", String::from_utf8_lossy(&entry.name));
            if entry.mode == b"160000" {
                return Err(Fail::Submodule(path()));
            }
            // The same folder at two places is one tree, looked at once.
            if entry.is_folder() && seen.insert(entry.id) {
                let path = path() + "/";
                if path.len() > 1 << 16 {
                    return Err(Fail::Git("folders too deep in each other".into()));
                }
                to_do.push((path, entry.id));
            }
        }
    }
    Ok(seen)
}

/// The file at a path; none where there is none.
pub fn find(objects: &Objects, root: Id, path: &str) -> Result<Option<Id>, Fail> {
    let mut tree = root;
    let mut parts = path.split('/').peekable();
    while let Some(part) = parts.next() {
        let Some(entry) = entries(objects, tree)?
            .into_iter()
            .find(|entry| entry.name == part.as_bytes())
        else {
            return Ok(None);
        };
        match parts.peek() {
            None if entry.is_file() => return Ok(Some(entry.id)),
            Some(_) if entry.is_folder() => tree = entry.id,
            _ => return Err(Fail::NotAFile(path.into())),
        }
    }
    Ok(None)
}

/// The trees with a file written into them, new ones only, the root's last. Where `find` finds no fault.
pub fn with_file(
    objects: &Objects,
    root: Option<Id>,
    path: &str,
    file: Id,
) -> Result<Vec<Object>, Fail> {
    let parts: Vec<&str> = path.split('/').collect();
    // From the root down what each folder on the way holds, then from the file up each with the one below.
    let mut on_the_way = vec![];
    let mut tree = root;
    for part in &parts {
        let mut held = tree
            .map(|tree| entries(objects, tree))
            .transpose()?
            .unwrap_or_default();
        let there = held
            .iter()
            .position(|entry| entry.name == part.as_bytes())
            .map(|at| held.remove(at));
        tree = there
            .as_ref()
            .filter(|entry| entry.is_folder())
            .map(|entry| entry.id);
        on_the_way.push((held, there));
    }
    let mut made = vec![];
    let mut id = file;
    for ((mut held, there), part) in on_the_way.into_iter().zip(&parts).rev() {
        let mode = match there {
            // A program stays one.
            Some(there) => there.mode,
            None if made.is_empty() => b"100644".to_vec(),
            None => FOLDER.to_vec(),
        };
        held.push(Entry {
            mode,
            name: part.as_bytes().to_vec(),
            id,
        });
        let tree = written(held);
        id = id_of(Kind::Tree, &tree);
        made.push((Kind::Tree, tree));
    }
    Ok(made)
}

fn written(mut entries: Vec<Entry>) -> Vec<u8> {
    // Git sorts a folder as if its name ended in a slash.
    entries.sort_by_cached_key(|entry| {
        [&entry.name[..], if entry.is_folder() { b"/" } else { b"" }].concat()
    });
    entries
        .iter()
        .flat_map(|entry| [&entry.mode[..], b" ", &entry.name, b"\0", &entry.id.0].concat())
        .collect()
}

#[cfg(test)]
mod tests;
