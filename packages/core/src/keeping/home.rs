//! The lists of Home (apps/web lib/homeLists.ts, J132): what comes first of the workspaces listed,
//! what a search finds, how a time is said. A list is given back as places in the one that came, so
//! that nothing goes across twice. How the reader's language orders names, and which zone they are
//! in, only the client knows: it is asked.

use std::cmp::Ordering;
use std::collections::BTreeSet;

use serde::Deserialize;
use serde_json::{Value, json};
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use super::time;
use crate::from_text::from_text;
use crate::js;
use crate::steps::{self, Client, Done, Stop};

/// A workspace as it is listed; what else it says is not looked at.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Listed {
    id: String,
    name: String,
    role: String,
    owner: Option<String>,
    created_at: String,
    opened_at: Option<String>,
    #[serde(default)]
    starred: bool,
    space: Option<Space>,
}

#[derive(Deserialize)]
struct Space {
    id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Sort {
    Opened,
    Name,
    Created,
}

/// Whose workspaces (`{anyone}`, `{you}`: the user's own, `{owner}`: those of one by name), or
/// which space's (J133: `{any}`, `{none}`: those in none, `{space}`: those of one by its id).
#[derive(Default, Deserialize)]
#[serde(default)]
struct Filter {
    you: bool,
    owner: Option<String>,
    none: bool,
    space: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Asked {
    /// `sorted`; by when they were opened it is `recent`.
    Sorted { workspaces: Vec<Listed>, by: Sort },
    /// `favourites`.
    Favourites { workspaces: Vec<Listed> },
    /// `matching`.
    Matching {
        workspaces: Vec<Listed>,
        typed: String,
    },
    /// `ownedBy`.
    OwnedBy {
        workspaces: Vec<Listed>,
        filter: Filter,
    },
    /// `inSpace`.
    InSpace {
        workspaces: Vec<Listed>,
        filter: Filter,
    },
    /// `otherOwners`.
    Owners { workspaces: Vec<Listed> },
    /// `spacesOf`.
    Spaces { workspaces: Vec<Listed> },
    /// `openedSaid`.
    #[serde(rename_all = "camelCase")]
    OpenedSaid { opened_at: Option<String>, now: f64 },
    /// A file of a workspace on Recent that does not open from there (a native app's, by a bookmark):
    /// what its row says, and the one thing it offers.
    FileSaid { state: FileState },
    /// The name of a blank workspace (the web's useBlankWorkspace.ts, J161): "Untitled", or
    /// "Untitled 2" and on where one of that name is.
    Untitled { names: Vec<String> },
    /// What a row of Home says of what it does, and what is said after (the web's WorkspaceRows.vue,
    /// J132, J165), for a native app.
    RowWords { name: String },
    /// A copy's name (the web's useWorkspaces.ts `duplicate`): "Name (copy)", or "(copy 2)" and on
    /// where that is taken, no longer than a name may be.
    CopyName { name: String, names: Vec<String> },
    /// What Favourites says with none in it (the web's HomePage.vue).
    FavouritesNone,
}

/// The longest a workspace's name may be (`MAX_NAME` of the web's useWorkspaces.ts), in characters.
const MAX_NAME: usize = 200;

/// `duplicate`'s name: the name cut, by code points, to leave room for the mark, as the web's
/// `[...name].slice(0, MAX_NAME - mark.length)` does.
fn copy_name(name: &str, names: &[String]) -> String {
    (1..)
        .map(|n| {
            let mark = if n == 1 {
                " (copy)".to_string()
            } else {
                format!(" (copy {n})")
            };
            let room = MAX_NAME.saturating_sub(js::length(&mark));
            name.chars().take(room).collect::<String>() + &mark
        })
        .find(|made| !names.iter().any(|one| one == made))
        .unwrap_or_default()
}

fn row_words(name: &str) -> Value {
    json!({
        "do": "said",
        "star": format!("Star {name}"),
        "more": format!("More for {name}"),
        "duplicate": "Duplicate",
        "delete": "Delete",
        "ask": {
            "title": "Delete the workspace?",
            "says": format!("\"{name}\" goes with every diagram, object and connection in it, and its change log, for everybody it is shared with. Undo, on the note that says it went, brings it back for a few seconds."),
            "confirm": "Delete workspace",
            "cancel": "Cancel",
        },
        "copied": { "says": format!("Copied as \"{name}\"."), "open": "Open" },
        "deleted": { "says": format!("Deleted \"{name}\"."), "undo": "Undo" },
        "copyFailed": format!("\"{name}\" could not be copied."),
        "deleteFailed": format!("\"{name}\" could not be deleted."),
    })
}

/// Why a file on Recent does not open: `gone`, its bookmark finds it no more; `closed`, it is found
/// and the app may not read it any more.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum FileState {
    Gone,
    Closed,
}

/// What the row of a file on Recent says that does not open, and what it offers: the file itself is
/// never touched.
fn file_said(state: &FileState) -> Value {
    let said = match state {
        FileState::Gone => "Not found: deleted, or moved where Drillgram cannot follow it.",
        FileState::Closed => {
            "Drillgram may no longer open it: open it again with \u{201C}Open a file\u{201D}."
        }
    };
    json!({ "do": "said", "said": said, "remove": "Remove from Recent" })
}

/// Where each text comes among them all, those alike at the same place: `like` a list of `names`
/// (case and accents do not count, numbers as numbers), or as `plain` text is ordered.
pub(super) async fn ranked(client: &Client, texts: &[&String], like: &str) -> Done<Vec<f64>> {
    let ranks: Vec<f64> = client
        .find(json!({ "do": "rank", "texts": texts, "like": like }))
        .await?;
    if ranks.len() != texts.len() {
        return Err(Stop::Odd("a rank for each text".into()));
    }
    Ok(ranks)
}

fn moment(written: &str) -> Done<f64> {
    time::parse(written).ok_or_else(|| Stop::Unported(format!("the time {written}")))
}

/// What a workspace is ordered by.
struct Key {
    opened: Option<f64>,
    created: f64,
    name: f64,
    id: f64,
}

impl Key {
    fn by_name(&self, other: &Key) -> Ordering {
        let by_name = self.name.total_cmp(&other.name);
        by_name.then(self.id.total_cmp(&other.id))
    }

    fn newest(&self, other: &Key) -> Ordering {
        let by_time = other.created.total_cmp(&self.created);
        by_time.then_with(|| self.by_name(other))
    }

    /// The one opened last first; those never opened after them, the newest first.
    fn recent(&self, other: &Key) -> Ordering {
        match (self.opened, other.opened) {
            (Some(a), Some(b)) => b.total_cmp(&a).then_with(|| self.by_name(other)),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => self.newest(other),
        }
    }
}

/// The places of `chosen` in order.
async fn sorted(client: &Client, all: &[Listed], chosen: Vec<usize>, by: Sort) -> Done<Value> {
    if chosen.len() < 2 {
        return Ok(places(chosen));
    }
    let names: Vec<&String> = chosen.iter().map(|&at| &all[at].name).collect();
    let ids: Vec<&String> = chosen.iter().map(|&at| &all[at].id).collect();
    let names = ranked(client, &names, "names").await?;
    let ids = ranked(client, &ids, "plain").await?;
    let mut keyed = Vec::new();
    for (i, at) in chosen.into_iter().enumerate() {
        let opened = all[at].opened_at.as_deref().map(moment).transpose()?;
        let created = moment(&all[at].created_at)?;
        let (name, id) = (names[i], ids[i]);
        let key = Key {
            opened,
            created,
            name,
            id,
        };
        keyed.push((key, at));
    }
    keyed.sort_by(|(a, _), (b, _)| match by {
        Sort::Opened => a.recent(b),
        Sort::Name => a.by_name(b),
        Sort::Created => a.newest(b),
    });
    Ok(places(keyed.into_iter().map(|(_, at)| at).collect()))
}

fn places(chosen: Vec<usize>) -> Value {
    json!({ "do": "list", "places": chosen })
}

fn chosen(all: &[Listed], fits: impl Fn(&Listed) -> bool) -> Vec<usize> {
    (0..all.len()).filter(|&at| fits(&all[at])).collect()
}

fn is_yours(workspace: &Listed) -> bool {
    workspace.role == "owner"
}

/// Text as a search compares it: without case and without accents.
fn folded(text: &str) -> String {
    js::lower(
        &text
            .nfd()
            .filter(|c| !is_combining_mark(*c))
            .collect::<String>(),
    )
}

/// The texts of a set, in the order of their ranks.
fn in_order(texts: Vec<Value>, ranks: impl Fn(usize) -> (f64, f64)) -> Value {
    let mut order: Vec<usize> = (0..texts.len()).collect();
    order.sort_by(|&a, &b| {
        let (a, b) = (ranks(a), ranks(b));
        a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1))
    });
    let mut texts = texts;
    order.into_iter().map(|at| texts[at].take()).collect()
}

async fn owners(client: &Client, all: &[Listed]) -> Done<Value> {
    let mut seen = BTreeSet::new();
    let named = all.iter().filter(|one| !is_yours(one));
    let names: Vec<&String> = named
        .filter_map(|one| one.owner.as_ref().filter(|owner| !owner.is_empty()))
        .filter(|owner| seen.insert(*owner))
        .collect();
    let ranks = ranked(client, &names, "plain").await?;
    let names = names.into_iter().map(|name| json!(name)).collect();
    Ok(json!({ "do": "owners", "owners": in_order(names, |at| (ranks[at], 0.0)) }))
}

async fn spaces(client: &Client, all: &[Listed]) -> Done<Value> {
    let mut seen = BTreeSet::new();
    let spaces: Vec<&Space> = all
        .iter()
        .filter_map(|one| one.space.as_ref())
        .filter(|space| seen.insert(&space.id))
        .collect();
    let names: Vec<&String> = spaces.iter().map(|space| &space.name).collect();
    let ids: Vec<&String> = spaces.iter().map(|space| &space.id).collect();
    let names = ranked(client, &names, "names").await?;
    let ids = ranked(client, &ids, "plain").await?;
    let spaces = spaces.iter();
    let spaces = spaces.map(|space| json!({ "id": space.id, "name": space.name }));
    let ordered = in_order(spaces.collect(), |at| (names[at], ids[at]));
    Ok(json!({ "do": "spaces", "spaces": ordered }))
}

const MINUTE: f64 = 60_000.0;
const HOUR: f64 = 60.0 * MINUTE;
const DAY: f64 = 24.0 * HOUR;
/// The months as `en-GB` shortens them.
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec",
];

/// `openedSaid`: when a workspace was opened last, in words, as of `now`. A time after `now` (the
/// server's clock is ahead of the client's) is just now.
async fn opened_said(client: &Client, opened_at: Option<String>, now: f64) -> Done<String> {
    let Some(written) = opened_at else {
        return Ok("Not opened yet".into());
    };
    let at = moment(&written)?;
    let ago = now - at;
    let since = |unit: f64, word: &str| {
        let count = (ago / unit).floor();
        let many = if count == 1.0 { "" } else { "s" };
        format!("Opened {count} {word}{many} ago")
    };
    Ok(if ago < MINUTE {
        "Opened just now".into()
    } else if ago < HOUR {
        since(MINUTE, "minute")
    } else if ago < DAY {
        since(HOUR, "hour")
    } else if ago < 2.0 * DAY {
        "Opened yesterday".into()
    } else if ago < 7.0 * DAY {
        since(DAY, "day")
    } else {
        // How far the reader's zone is ahead at that moment, in minutes.
        let ahead: f64 = client.find(json!({ "do": "zone", "at": at })).await?;
        let (year, month, day) = time::date(at + ahead * MINUTE);
        format!("Opened on {day} {} {year}", MONTHS[month as usize - 1])
    })
}

async fn answered(client: Client, asked: Asked) -> Done<Value> {
    match asked {
        Asked::Sorted { workspaces, by } => {
            let every = chosen(&workspaces, |_| true);
            sorted(&client, &workspaces, every, by).await
        }
        Asked::Favourites { workspaces } => {
            let starred = chosen(&workspaces, |one| one.starred);
            sorted(&client, &workspaces, starred, Sort::Opened).await
        }
        Asked::Matching { workspaces, typed } => {
            let wanted = folded(js::trim(&typed));
            // Nothing for nothing typed.
            let found = chosen(&workspaces, |one| {
                !wanted.is_empty() && folded(&one.name).contains(&wanted)
            });
            sorted(&client, &workspaces, found, Sort::Opened).await
        }
        Asked::OwnedBy { workspaces, filter } => {
            Ok(places(chosen(&workspaces, |one| match &filter.owner {
                _ if filter.you => is_yours(one),
                Some(owner) => !is_yours(one) && one.owner.as_ref() == Some(owner),
                None => true,
            })))
        }
        Asked::InSpace { workspaces, filter } => {
            Ok(places(chosen(&workspaces, |one| match &filter.space {
                _ if filter.none => one.space.is_none(),
                Some(id) => one.space.as_ref().is_some_and(|space| space.id == *id),
                None => true,
            })))
        }
        Asked::Owners { workspaces } => owners(&client, &workspaces).await,
        Asked::Spaces { workspaces } => spaces(&client, &workspaces).await,
        Asked::OpenedSaid { opened_at, now } => {
            let said = opened_said(&client, opened_at, now).await?;
            Ok(json!({ "do": "said", "said": said }))
        }
        Asked::FileSaid { state } => Ok(file_said(&state)),
        Asked::RowWords { name } => Ok(row_words(&name)),
        Asked::CopyName { name, names } => {
            Ok(json!({ "do": "said", "name": copy_name(&name, &names) }))
        }
        Asked::FavouritesNone => Ok(
            json!({ "do": "said", "said": "No favourites yet. Star a workspace to find it here." }),
        ),
        Asked::Untitled { names } => {
            let taken = |name: &str| names.iter().any(|one| one == name);
            let name = std::iter::once("Untitled".to_string())
                .chain((2..).map(|n| format!("Untitled {n}")))
                .find(|name| !taken(name))
                .unwrap_or_default();
            Ok(json!({ "do": "said", "name": name }))
        }
    }
}

/// `{op, …}` → the first step, or the answer.
pub fn home_json(input: &str) -> String {
    match from_text::<Asked>(input) {
        Ok(asked) => steps::begin(|client| answered(client, asked)).to_string(),
        Err(why) => json!({ "error": format!("no list of Home: {why}") }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_row_says_its_actions_and_what_they_did_as_the_web_does() {
        let said: Value =
            from_text(&home_json(r#"{"op":"rowWords","name":"Tram network"}"#)).unwrap();
        assert_eq!(said["star"], "Star Tram network");
        assert_eq!(said["more"], "More for Tram network");
        assert_eq!(said["duplicate"], "Duplicate");
        assert_eq!(said["delete"], "Delete");
        assert_eq!(said["ask"]["title"], "Delete the workspace?");
        assert_eq!(said["ask"]["confirm"], "Delete workspace");
        assert!(
            said["ask"]["says"]
                .as_str()
                .unwrap()
                .starts_with("\"Tram network\" goes with every diagram")
        );
        assert_eq!(
            said["copied"],
            json!({ "says": "Copied as \"Tram network\".", "open": "Open" })
        );
        assert_eq!(
            said["deleted"],
            json!({ "says": "Deleted \"Tram network\".", "undo": "Undo" })
        );
        assert_eq!(said["copyFailed"], "\"Tram network\" could not be copied.");
        assert_eq!(
            said["deleteFailed"],
            "\"Tram network\" could not be deleted."
        );
        let none: Value = from_text(&home_json(r#"{"op":"favouritesNone"}"#)).unwrap();
        assert_eq!(
            none["said"],
            "No favourites yet. Star a workspace to find it here."
        );
    }

    #[test]
    fn a_copy_is_named_after_what_it_copies_and_kept_apart() {
        let named = |name: &str, names: &str| -> String {
            let said: Value = from_text(&home_json(&format!(
                r#"{{"op":"copyName","name":{},"names":{names}}}"#,
                json!(name)
            )))
            .unwrap();
            said["name"].as_str().unwrap().to_string()
        };
        assert_eq!(named("Shop", "[]"), "Shop (copy)");
        assert_eq!(named("Shop", r#"["Shop (copy)"]"#), "Shop (copy 2)");
        let long = "x".repeat(199);
        assert_eq!(
            named(&long, "[]").chars().count(),
            200,
            "no longer than a name may be"
        );
        assert!(
            named(&"😀".repeat(199), "[]").ends_with(" (copy)"),
            "cut by code points"
        );
    }

    #[test]
    fn a_blank_workspace_is_untitled_or_untitled_and_a_number() {
        let named = |names: &str| -> Value {
            from_text(&home_json(&format!(
                r#"{{"op":"untitled","names":{names}}}"#
            )))
            .unwrap()
        };
        assert_eq!(named("[]")["name"], "Untitled");
        assert_eq!(
            named(r#"["Untitled","Untitled 2","Shop"]"#)["name"],
            "Untitled 3"
        );
        assert_eq!(named(r#"["Untitled 2"]"#)["name"], "Untitled");
    }

    #[test]
    fn a_file_that_does_not_open_says_why_and_offers_to_be_taken_off() {
        let gone: Value = from_text(&home_json(r#"{"op":"fileSaid","state":"gone"}"#)).unwrap();
        assert_eq!(
            gone["said"],
            "Not found: deleted, or moved where Drillgram cannot follow it."
        );
        assert_eq!(gone["remove"], "Remove from Recent");
        let closed: Value = from_text(&home_json(r#"{"op":"fileSaid","state":"closed"}"#)).unwrap();
        assert_eq!(
            closed["said"],
            "Drillgram may no longer open it: open it again with \u{201C}Open a file\u{201D}."
        );
        assert!(home_json(r#"{"op":"fileSaid","state":"lost"}"#).contains("error"));
    }
}
