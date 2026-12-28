//! Where the file is, and whose commit it becomes: names checked before anything is sent.
use crate::Fail;

/// A repository on the server, one branch of it, one file in that.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place {
    pub(crate) repository: String,
    pub(crate) branch: String,
    pub(crate) file: String,
}

/// Longer than any name is; a line of git's protocol holds 65,516 bytes.
pub(crate) const LONGEST: usize = 4096;

impl Place {
    /// `repository`: the path as the server knows it. `branch`: one name, without "refs/heads/".
    /// `file`: its path in the repository, folders between slashes.
    pub fn new(repository: &str, branch: &str, file: &str) -> Result<Place, Fail> {
        let check = |what, name: &str, good: fn(&str) -> bool| match good(name)
            && !name.is_empty()
            && name.len() <= LONGEST
        {
            true => Ok(name.to_string()),
            false => Err(Fail::Name {
                what,
                name: name.into(),
            }),
        };
        Ok(Place {
            repository: check("repository", repository, is_repository)?,
            branch: check("branch", branch, is_branch)?,
            file: check("file", file, |name| name.split('/').all(is_in_a_folder))?,
        })
    }
}

/// It stands in a command as one quoted word: a dash before it would still be an option to git.
fn is_repository(name: &str) -> bool {
    !name.starts_with('-') && !name.contains(char::is_control)
}

/// As `git check-ref-format --branch` has it, and no sign that means more than one branch or a force to a push.
fn is_branch(name: &str) -> bool {
    !name.starts_with(['-', '+'])
        && !matches!(name, "@" | "HEAD")
        && !name.ends_with('.')
        && !name.contains("..")
        && !name.contains("@{")
        && !name.contains(|c: char| c.is_ascii_control() || " ~^:?*[\\".contains(c))
        && name
            .split('/')
            .all(|part| !part.is_empty() && !part.starts_with('.') && !part.ends_with(".lock"))
}

/// One part of a file's path. Not git's own folder either, by none of the names a Mac or Windows takes for it.
fn is_in_a_folder(name: &str) -> bool {
    let seen: String = name.chars().filter(|c| !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')).collect();
    // After a colon Windows has a part of the same file or folder.
    let seen = seen.split(':').next().unwrap_or_default();
    let seen = seen.trim_end_matches(['.', ' ']).to_ascii_lowercase();
    !matches!(name, "" | "." | "..")
        && !matches!(&seen[..], ".git" | "git~1")
        && !name.contains(|c: char| c.is_control() || c == '\\')
}

/// Whom a commit names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Author {
    pub(crate) name: String,
    pub(crate) address: String,
}

impl Author {
    pub fn new(name: &str, address: &str) -> Result<Author, Fail> {
        // A commit has them in one line, the address between angle brackets.
        let good = |text: &str| {
            text.len() <= LONGEST
                && !text.contains(|c: char| c.is_control() || matches!(c, '<' | '>'))
        };
        if name.trim().is_empty() || !good(name) || !good(address) {
            return Err(Fail::Name {
                what: "author",
                name: format!("{name} <{address}>"),
            });
        }
        Ok(Author {
            name: name.trim().into(),
            address: address.trim().into(),
        })
    }
}
