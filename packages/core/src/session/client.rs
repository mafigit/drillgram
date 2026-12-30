//! What only a client has and gives a tool besides its arguments: the moment, the day and fresh
//! ids with every call; and, where a tool says it wants them (`Fault::Wants`), the user's other
//! workspaces and what they say (J99), the app's icons (J7), the libraries of custom ones (#104),
//! the courses' file and the learner's bookmarks in them, and whether they arrange for short lines
//! (J131). A tool answers `{wants: [...]}` before it changes anything, the client asks its server,
//! its storage or its bundle, and asks the core again with what it was asked for: nothing is
//! brought across that the tool does not read. Each want is a round, so a tool says all it wants
//! at once where it can.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};

use super::Fault;
use super::lesson::Tutorials;
use crate::tutorial::course;

/// Another workspace of the user's (`otherWorkspaces`).
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct OtherWorkspace {
    pub id: String,
    pub name: String,
}

/// What the workspaces chosen say now (`readLandscapes`), and the names of those that could not be
/// read, those apart whose log holds a change of a later version or that a core broke over. The sources go into the event as they come: the reducer checks them.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Landscapes {
    pub sources: Vec<Value>,
    pub unread: Vec<String>,
    #[serde(default)]
    pub later: Vec<String>,
    #[serde(default)]
    pub broken: Vec<String>,
}

/// An icon of the app's own library (`virtual:tech-icons`), as the client lists them.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct AppIcon {
    pub name: String,
    pub title: String,
    pub set: String,
    pub licence: String,
}

/// A set of a library of custom icons (`LibrarySet`), with the names of its icons.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct LibrarySet {
    pub prefix: String,
    pub name: String,
    pub licence: String,
    #[serde(default)]
    pub author: Option<String>,
    pub names: Vec<String>,
}

/// The sets of a library: this browser's (`browser`) or the space's (`space`).
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Library {
    pub place: String,
    pub sets: Vec<LibrarySet>,
}

thread_local! {
    /// The app's icons as they were given last: some 6,000 (half a megabyte, 4 ms to read), so they
    /// come across once and serve every session.
    static APP_ICONS: RefCell<Option<Rc<Vec<AppIcon>>>> = const { RefCell::new(None) };
}

/// A field that may be there and say nothing: `null` is `Some(None)`.
fn there<'de, T, D>(from: D) -> Result<Option<T>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    T::deserialize(from).map(Some)
}

/// The client's own part of a tool's asking.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FromClient {
    #[serde(default)]
    pub workspaces: Option<Vec<OtherWorkspace>>,
    #[serde(default)]
    pub landscapes: Option<Landscapes>,
    #[serde(default)]
    app_icons: Option<Vec<AppIcon>>,
    /// The libraries, this browser's first; `Some(None)` where the client has no custom icons.
    #[serde(default, deserialize_with = "there")]
    pub icon_sets: Option<Option<Vec<Library>>>,
    /// The pictures wanted, by the icon's whole name; none for one that is gone.
    #[serde(default)]
    pub icon_pictures: HashMap<String, Option<String>>,
    /// The pictures of the app's icons a drawing shows, as `data:` URLs; none for one the client has not.
    #[serde(default)]
    pub icon_urls: Option<HashMap<String, String>>,
    /// The course file (`packages/core/js/courses.ts`), taken out as it is kept.
    #[serde(default)]
    courses: Option<Value>,
    /// What the client keeps and shows of the courses; `Some(None)` where it has none, as a guest.
    #[serde(default, deserialize_with = "there")]
    pub tutorials: Option<Option<Tutorials>>,
    /// Whether the user's Arrange keeps lines short, their choice in the editor.
    #[serde(default)]
    pub short_paths: Option<bool>,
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

pub(crate) fn want_app_icons() -> Value {
    json!({ "want": "appIcons" })
}

pub(crate) fn want_courses() -> Value {
    json!({ "want": "courses" })
}

pub(crate) fn want_icon_sets() -> Value {
    json!({ "want": "iconSets" })
}

/// The app's icons, where a client has given them.
pub(crate) fn app_icons() -> Option<Rc<Vec<AppIcon>>> {
    APP_ICONS.with_borrow(Clone::clone)
}

/// Keeps the app's icons for this question and all after it.
#[cfg(feature = "full")]
pub(super) fn give_app_icons(icons: &Value) -> Result<(), String> {
    let icons = crate::js::read(icons).ok_or("these are no icons of the app's")?;
    APP_ICONS.set(Some(Rc::new(icons)));
    Ok(())
}

impl FromClient {
    /// Keeps the app's icons for this call and all after it.
    pub(crate) fn keep_app_icons(&mut self) {
        if let Some(icons) = self.app_icons.take() {
            APP_ICONS.set(Some(Rc::new(icons)));
        }
    }

    /// Keeps the course file for this call and all after it, or says why it is none.
    pub(crate) fn keep_courses(&mut self) -> Result<(), String> {
        self.courses.take().map_or(Ok(()), course::keep)
    }

    pub(crate) fn icon_urls(&self, names: &[&str]) -> Result<&HashMap<String, String>, Fault> {
        wanted(
            self.icon_urls.as_ref(),
            json!({ "want": "iconUrls", "names": names }),
        )
    }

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
