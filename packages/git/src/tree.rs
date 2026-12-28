//! Git's trees, one for each folder: a file found in them, and written.
use crate::pack::{Kind, Object, Objects, id_of};
use crate::place::LONGEST;
use crate::{Fail, Id};
use std::collections::HashSet;

struct Entry<'a> {
    /// As it was written: old programs put a 0 before a folder's.
    mode: &'a [u8],
    kind: u32,
    name: &'a [u8],
    id: Id,
}

const FOLDER: u32 = 0o40000;
const FILE: u32 = 0o100000;
const LINK: u32 = 0o120000;

impl<'a> Entry<'a> {
    fn new(mode: &'a [u8], name: &'a [u8], id: Id) -> Option<Entry<'a>> {
        let digits = !mode.is_empty() && mode.iter().all(|byte| matches!(byte, b'0'..=b'7'));
        let number = std::str::from_utf8(mode).ok().filter(|_| digits)?;
        let kind = u32::from_str_radix(number, 8).ok()? & 0o170000;
        Some(Entry {
            mode,
            kind,
            name,
            id,
        })
    }
    fn is_folder(&self) -> bool {
        self.kind == FOLDER
    }
    /// Readable, perhaps a program too: no link, no submodule.
    fn is_file(&self) -> bool {
        self.kind == FILE
    }
    /// Whatever is nothing else, as git has it.
    fn is_submodule(&self) -> bool {
        !matches!(self.kind, FOLDER | FILE | LINK)
    }
    /// The mode as git writes it, also of what stays as it is. A tree with another one is a new object that a
    /// server may refuse (`receive.fsckObjects`).
    fn written_mode(&self) -> &'a [u8] {
        let zeros = self.mode.iter().take_while(|byte| **byte == b'0').count();
        match self.kind {
            FOLDER => b"40000",
            _ => &self.mode[zeros..],
        }
    }
    /// Git sorts a folder as if its name ended in a slash.
    fn sorted_as(&self) -> impl Iterator<Item = &u8> {
        self.name.iter().chain(self.is_folder().then_some(&b'/'))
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

/// One after another: a tree may be large.
fn entries(
    objects: &Objects,
    tree: Id,
) -> Result<impl Iterator<Item = Result<Entry<'_>, Fail>>, Fail> {
    let mut rest = of_kind(objects, tree, Kind::Tree)?;
    Ok(std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let entry = (|| {
            let nul = rest.iter().position(|byte| *byte == 0)?;
            let space = rest[..nul].iter().position(|byte| *byte == b' ')?;
            let id = rest.get(nul + 1..nul + 21)?.try_into().ok()?;
            Entry::new(&rest[..space], &rest[space + 1..nul], Id(id))
        })();
        // Broken, it ends there.
        rest = entry.as_ref().map_or(&[], |entry| {
            &rest[entry.mode.len() + entry.name.len() + 22..]
        });
        Some(entry.ok_or_else(|| Fail::Git("a broken tree".into())))
    }))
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
    // Every folder by the one it is in and its name there: a path is made of them only for the one that needs
    // it, since long names above many folders would make far more of them than came.
    let mut folders: Vec<(usize, &[u8])> = vec![(0, b"")];
    let mut to_do = vec![(0, root)];
    while let Some((folder, tree)) = to_do.pop() {
        for entry in entries(objects, tree)? {
            let entry = entry?;
            if entry.is_submodule() {
                return Err(Fail::Submodule(path(&folders, folder, entry.name)));
            }
            // The same folder at two places is one tree, looked at once. One that did not come is told at once.
            if entry.is_folder() && !seen.contains(&entry.id) {
                of_kind(objects, entry.id, Kind::Tree)?;
                seen.insert(entry.id);
                to_do.push((folders.len(), entry.id));
                folders.push((folder, entry.name));
            }
        }
    }
    Ok(seen)
}

/// The path of what is in a folder; of a long one its end.
fn path(folders: &[(usize, &[u8])], mut folder: usize, name: &[u8]) -> String {
    let mut parts = vec![name];
    while folder != 0 {
        parts.push(folders[folder].1);
        folder = folders[folder].0;
    }
    parts.reverse();
    let path = parts.join(&b'/');
    String::from_utf8_lossy(&path[path.len().saturating_sub(LONGEST)..]).into_owned()
}

/// The file at a path; none where there is none.
pub fn find(objects: &Objects, root: Id, path: &str) -> Result<Option<Id>, Fail> {
    let mut tree = root;
    let mut parts = path.split('/').peekable();
    while let Some(part) = parts.next() {
        let named = |entry: &Result<Entry, Fail>| match entry {
            Ok(entry) => entry.name == part.as_bytes(),
            Err(_) => true,
        };
        let Some(entry) = entries(objects, tree)?.find(named).transpose()? else {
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
            .map(|tree| entries(objects, tree)?.collect::<Result<Vec<_>, _>>())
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
            None if made.is_empty() => b"100644",
            None => b"40000",
        };
        held.push(Entry::new(mode, part.as_bytes(), id).expect("a mode"));
        let tree = written(held);
        id = id_of(Kind::Tree, &tree);
        made.push((Kind::Tree, tree));
    }
    Ok(made)
}

fn written(mut entries: Vec<Entry>) -> Vec<u8> {
    entries.sort_by(|one, other| one.sorted_as().cmp(other.sorted_as()));
    let mut tree = vec![];
    for entry in entries {
        for part in [entry.written_mode(), b" ", entry.name, b"\0", &entry.id.0] {
            tree.extend(part);
        }
    }
    tree
}

#[cfg(test)]
mod tests;
