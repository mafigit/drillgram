//! Where the file is, and whose commit it becomes: names checked before anything is sent.
use crate::Fail;

/// A repository on the server, one branch of it, one file in that.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place {
    pub(crate) repository: String,
    pub(crate) branch: String,
    pub(crate) file: String,
}

impl Place {
    /// `repository`: the path as the server knows it. `branch`: one name, without "refs/heads/".
    /// `file`: its path in the repository, folders between slashes.
    pub fn new(repository: &str, branch: &str, file: &str) -> Result<Place, Fail> {
        let _ = (repository, branch, file);
        todo!()
    }
}

/// Whom a commit names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Author {
    pub(crate) name: String,
    pub(crate) address: String,
}

impl Author {
    pub fn new(name: &str, address: &str) -> Result<Author, Fail> {
        let _ = (name, address);
        todo!()
    }
}
