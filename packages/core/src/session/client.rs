//! What only a client has and gives a tool besides its arguments: the moment, the day and fresh
//! ids with every call; and, where a tool says it wants them (`Fault::Wants`), the user's other
//! workspaces and what they say (J99), the app's icons (J7) and the libraries of custom ones
//! (#104). A tool answers `{wants: [...]}` before it changes anything, the client asks its server,
//! its storage or its bundle, and asks the core again with what it was asked for: nothing is
//! brought across that the tool does not read. Each want is a round, so a tool says all it wants
//! at once where it can.

use serde::Deserialize;
use serde_json::{Value, json};

use super::Fault;

/// Another workspace of the user's (`otherWorkspaces`).
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct OtherWorkspace {
    pub id: String,
    pub name: String,
}

/// What the workspaces chosen say now (`readLandscapes`), and the names of those that could not be
/// read. The sources go into the event as they come: the reducer checks them.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Landscapes {
    pub sources: Vec<Value>,
    pub unread: Vec<String>,
}

/// The client's own part of a tool's asking.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FromClient {
    #[serde(default)]
    pub workspaces: Option<Vec<OtherWorkspace>>,
    #[serde(default)]
    pub landscapes: Option<Landscapes>,
}

/// What the client gives a tool besides its arguments.
pub(crate) struct Given<'a> {
    pub at: &'a str,
    pub day: &'a str,
    pub ids: &'a [String],
    pub client: &'a FromClient,
}

impl Given<'_> {
    /// The `n`th fresh id, in the order the reference asks for them.
    pub(crate) fn fresh(&self, n: usize) -> Result<String, Fault> {
        self.ids
            .get(n)
            .cloned()
            .ok_or_else(|| Fault::Unported("a comment with no fresh id given".into()))
    }
}

/// One thing the client gave, or that it is wanted.
pub(crate) fn wanted<T>(given: Option<T>, want: Value) -> Result<T, Fault> {
    given.ok_or_else(|| Fault::Wants(vec![want]))
}

impl FromClient {
    pub(crate) fn workspaces(&self) -> Result<&[OtherWorkspace], Fault> {
        wanted(self.workspaces.as_deref(), json!({ "want": "workspaces" }))
    }

    pub(crate) fn landscapes(&self, chosen: &[Value]) -> Result<&Landscapes, Fault> {
        wanted(
            self.landscapes.as_ref(),
            json!({ "want": "landscapes", "chosen": chosen }),
        )
    }
}
