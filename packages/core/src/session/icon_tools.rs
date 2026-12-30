//! The tools of icons (slice 4c of #119), as apps/web's `runAgentTool` (lib/agentEditor.ts) runs
//! them on a `sessionEditor`: the app's own (J7) and custom ones (#104), which stand in the
//! workspace, in this browser's library or in the space's. The app's icons and the libraries are
//! the client's (`client.rs`): it lists them, and gives the one picture that comes in.

use std::cmp::Ordering;

use serde_json::{Value, json};

use super::client::{Given, Library, app_icons, want_app_icons, want_icon_sets, wanted};
use super::edit::{box_of, changed, event, text, texts};
use super::schema::{Schema, id, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::describe::describe_event;
use crate::icons::{MAX_ICONS_EVENT, import_problem, is_icon_part};
use crate::js;
use crate::locale;
use crate::model::Workspace;
use crate::svg_icon::{IconSetInfo, Unread, read_icon_files, read_iconify};

/// The tools `run` runs, in the reference's order.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 4] = [
    "search_icons",
    "set_box_icons",
    "import_icons",
    "remove_icon_set",
];

/// Runs a tool of slice 4c; `None` for one that is not of it.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    given: &Given,
) -> Option<Answered> {
    let ran = match tool {
        "search_icons" => search_icons(session, args, given),
        "set_box_icons" => set_box_icons(session, args, given),
        "import_icons" => import_icons(session, args, given),
        "remove_icon_set" => remove_icon_set(session, args, given),
        _ => return None,
    };
    Some(ran)
}

/// A set of custom icons wherever it is (`CatalogueSet`): the workspace's details before those of
/// a library, this browser's before the space's.
pub(super) struct CatalogueSet {
    pub prefix: String,
    pub name: String,
    pub licence: String,
    author: Option<String>,
    pub names: Vec<String>,
    /// The names the workspace holds.
    held: Vec<String>,
    /// The libraries that have the set, in the order the client gives them.
    pub places: Vec<String>,
}

impl CatalogueSet {
    /// `details`: what the set says of itself, the author only where there is one.
    fn details(&self) -> Value {
        event(vec![
            ("prefix", Some(json!(self.prefix))),
            ("name", Some(json!(self.name))),
            ("licence", Some(json!(self.licence))),
            ("author", self.author().map(|author| json!(author))),
        ])
    }

    pub fn author(&self) -> Option<&str> {
        self.author.as_deref().filter(|author| !author.is_empty())
    }
}

/// `catalogueSets`, before they are put in order: the sets of the workspace and of the libraries,
/// one per prefix.
pub(super) fn catalogue_sets(ws: &Workspace, libraries: &[Library]) -> Vec<CatalogueSet> {
    let mut sets: Vec<CatalogueSet> = Vec::new();
    for set in ws.icon_sets.iter().flatten() {
        let names: Vec<String> = set.icons.keys().cloned().collect();
        sets.push(CatalogueSet {
            prefix: set.prefix.clone(),
            name: set.name.clone(),
            licence: set.licence.clone(),
            author: set.author.clone(),
            held: names.clone(),
            names,
            places: Vec::new(),
        });
    }
    for library in libraries {
        for set in &library.sets {
            if let Some(known) = sets.iter_mut().find(|known| known.prefix == set.prefix) {
                known.places.push(library.place.clone());
                let new = set.names.iter().filter(|name| !known.names.contains(name));
                let new: Vec<String> = new.cloned().collect();
                known.names.extend(new);
            } else {
                sets.push(CatalogueSet {
                    prefix: set.prefix.clone(),
                    name: set.name.clone(),
                    licence: set.licence.clone(),
                    author: set.author.clone(),
                    names: set.names.clone(),
                    held: Vec::new(),
                    places: vec![library.place.clone()],
                });
            }
        }
    }
    sets
}

/// The sets by their names, whatever their case, then by prefix; the icons of each by name.
fn in_order(mut sets: Vec<CatalogueSet>) -> Result<Vec<CatalogueSet>, Fault> {
    let unknown = std::cell::Cell::new(false);
    crate::js::sort_by(&mut sets, |a, b| {
        let by_name = locale::compare(&js::lower(&a.name), &js::lower(&b.name));
        let order = match by_name {
            Some(Ordering::Equal) => locale::compare(&a.prefix, &b.prefix),
            order => order,
        };
        unknown.set(unknown.get() || order.is_none());
        order.unwrap_or(Ordering::Equal)
    });
    if unknown.get() {
        return Err(Fault::Unported(
            "the order of icon sets by names the core cannot compare as ICU does".into(),
        ));
    }
    for set in &mut sets {
        crate::js::sort_by(&mut set.names, |a, b| js::utf16_cmp(a, b));
    }
    Ok(sets)
}

fn search_icons(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let limit = Schema::Num {
        int: true,
        min: Some(1.0),
        max: Some(50.0),
    };
    let schema = object(vec![
        ("query", Schema::text(Some(1.0), 200.0)),
        ("limit", Schema::Default(Box::new(limit), json!(20))),
    ]);
    let args = parse_args("search_icons", &schema, args)?;
    let query = js::lower(text(&args, "query").unwrap_or(""));
    let limit = args.get("limit").and_then(Value::as_f64).unwrap_or(20.0);
    let (Some(app), Some(libraries)) = (app_icons(), &given.client.icon_sets) else {
        let app = app_icons().is_none().then(want_app_icons);
        let sets = given.client.icon_sets.is_none().then(want_icon_sets);
        return Err(Fault::Wants(app.into_iter().chain(sets).collect()));
    };
    let mut found = Vec::new();
    // The custom icons (#104): the workspace's, then its libraries', each where it can be had. A
    // client without them has none, not those of the workspace either.
    if let Some(libraries) = libraries {
        for set in in_order(catalogue_sets(&session.opened()?.workspace, libraries))? {
            for name in &set.names {
                let whole = format!("{}:{name}", set.prefix);
                if !whole.contains(&query) && !js::lower(name).contains(&query) {
                    continue;
                }
                let held = set.held.contains(name);
                let place = if held { "workspace" } else { &set.places[0] };
                found.push(event(vec![
                    ("name", Some(json!(whole))),
                    ("title", Some(json!(name))),
                    ("where", Some(json!(place))),
                    ("set", Some(json!(set.name))),
                    ("licence", Some(json!(set.licence))),
                    ("author", set.author().map(|author| json!(author))),
                ]));
            }
        }
    }
    let app = app
        .iter()
        .filter(|icon| icon.name.contains(&query) || js::lower(&icon.title).contains(&query));
    let app = app.map(|icon| {
        let mut said = json!(icon);
        said["where"] = json!("app");
        said
    });
    let icons: Vec<Value> = found.into_iter().chain(app).take(limit as usize).collect();
    Ok(json!({ "icons": icons }))
}

/// `/^(?:[a-z0-9][a-z0-9-]*:)?[a-z0-9][a-z0-9-]*$/`: an icon of the app's, or `prefix:name`.
fn is_icon_name(name: &str) -> bool {
    match name.split_once(':') {
        Some((prefix, name)) => is_icon_part(prefix) && is_icon_part(name),
        None => is_icon_part(name),
    }
}

const ICON_NAME: &str = "^(?:[a-z0-9][a-z0-9-]*:)?[a-z0-9][a-z0-9-]*$";
const ICON_PART: &str = "^[a-z0-9][a-z0-9-]*$";
/// The most icons a box carries (`MAX_ICONS`).
const MAX_ICONS: f64 = 1.0;

/// An icon's name as a tool takes it.
pub(super) fn icon_name() -> Schema {
    Schema::Matching {
        trim: false,
        pattern: (is_icon_name, ICON_NAME),
        max: Some(200.0),
    }
}

/// The icons a tool takes for a box.
pub(super) fn icon_names() -> Schema {
    Schema::Array {
        item: Box::new(icon_name()),
        min: None,
        max: Some(MAX_ICONS),
        refines: Vec::new(),
    }
}

/// Whether the workspace holds a custom icon.
fn holds(ws: &Workspace, prefix: &str, name: &str) -> bool {
    let mut sets = ws.icon_sets.iter().flatten();
    sets.any(|set| set.prefix == prefix && set.icons.contains_key(name))
}

fn unknown_icon<T>(near: &[&str]) -> Result<T, Fault> {
    let mut said = String::from("Unknown icon. Use search_icons to find its name.");
    if !near.is_empty() {
        said = format!("{said} The nearest are: {}.", near.join(", "));
    }
    Err(Fault::Refused(said))
}

/// How many letters are to be put in, taken out or changed to make one name of the other (Levenshtein).
fn letters_apart(one: &str, other: &str) -> usize {
    let (one, other) = (one.as_bytes(), other.as_bytes());
    let mut row: Vec<usize> = (0..=other.len()).collect();
    for (i, a) in one.iter().enumerate() {
        let mut before = row[0];
        row[0] = i + 1;
        for (j, b) in other.iter().enumerate() {
            let changed = before + usize::from(a != b);
            before = row[j + 1];
            row[j + 1] = changed.min(before + 1).min(row[j] + 1);
        }
    }
    row[other.len()]
}

/// The names an agent may have meant by one that is none, the nearest first, five at most: a name that is
/// part of it, or it of the name, or one a few letters off. A server's session says them; the app does not.
fn nearest<'n>(
    session: &Session,
    asked: &str,
    names: impl Iterator<Item = &'n str>,
) -> Vec<&'n str> {
    if !session.guesses {
        return Vec::new();
    }
    let part = |one: &str, of: &str| one.len() >= 3 && of.contains(one);
    let mut near: Vec<(usize, &str)> = names
        .filter(|name| *name != asked)
        .filter_map(|name| {
            if part(name, asked) || part(asked, name) {
                return Some((name.len().abs_diff(asked.len()), name));
            }
            let apart = letters_apart(asked, name);
            (apart <= asked.len() / 3).then_some((apart, name))
        })
        .collect();
    near.sort_unstable();
    near.into_iter().take(5).map(|(_, name)| name).collect()
}

/// `appIconsKnown`: an icon without a prefix has to be one of the app's.
fn app_icon_known(session: &Session, icon: &str) -> Result<(), Fault> {
    let app = wanted(app_icons(), want_app_icons())?;
    let mut names = app.iter().map(|known| known.name.as_str());
    if names.clone().any(|name| name == icon) {
        Ok(())
    } else {
        unknown_icon(&nearest(session, icon, &mut names))
    }
}

/// `iconsKnown`: the icon a box is added or becomes another kind with (J76), one of the app's or a
/// custom one the workspace holds.
pub(super) fn icon_known(session: &Session, ws: &Workspace, icon: &str) -> Result<(), Fault> {
    match icon.split_once(':') {
        None => app_icon_known(session, icon),
        Some((prefix, name)) if holds(ws, prefix, name) => Ok(()),
        Some(_) => Err(Fault::Refused(format!(
            "This workspace holds no icon {icon}. set_box_icons brings one in from a library."
        ))),
    }
}

fn set_box_icons(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let schema = object(vec![("box_id", id()), ("icons", icon_names())]);
    let args = parse_args("set_box_icons", &schema, args)?;
    let id = text(&args, "box_id").unwrap_or("");
    let icons = texts(&args, "icons");
    let ws = session.opened()?.workspace;
    box_of(&ws, id)?;
    let set = json!({ "type": "objectIconsSet", "object": id, "icons": icons });
    let icon = icons.first().map_or("", String::as_str);
    let brought = (icon.split_once(':')).filter(|(prefix, name)| !holds(&ws, prefix, name));
    let Some((prefix, name)) = brought else {
        if !icon.is_empty() && !icon.contains(':') {
            app_icon_known(session, icon)?;
        }
        return Ok(changed(session.commit(&set, given.at)?));
    };
    // A custom icon the workspace does not hold comes in from its library in the same change.
    let libraries = wanted(given.client.icon_sets.as_ref(), want_icon_sets())?;
    let sets = catalogue_sets(&ws, libraries.as_deref().unwrap_or_default());
    let from = sets.iter().find(|set| set.prefix == prefix);
    let whole = |set: &CatalogueSet| -> Vec<String> {
        let names = set.names.iter();
        names.map(|name| format!("{}:{name}", set.prefix)).collect()
    };
    let unknown = || {
        let there: Vec<String> = sets.iter().flat_map(whole).collect();
        unknown_icon(&nearest(session, icon, there.iter().map(String::as_str)))
    };
    let Some(from) = from.filter(|set| set.names.iter().any(|known| known == name)) else {
        return unknown();
    };
    let picture = given.client.icon_pictures.get(icon);
    let in_space = from.places.iter().any(|place| place == "space");
    let place = if in_space { "space" } else { "browser" };
    let want = json!({ "want": "iconPicture", "place": place, "prefix": prefix, "name": name });
    let Some(svg) = wanted(picture, want)? else {
        return unknown();
    };
    let (details, icons) = (from.details(), json!({ name: svg }));
    if let Some(problem) = import_problem(&ws, &details, &icons) {
        return refused(problem);
    }
    let change = json!({
        "type": "changesApplied",
        "label": describe_event(&ws, &set)?,
        "events": [{ "type": "iconsImported", "set": details, "icons": icons }, set],
    });
    Ok(changed(session.commit(&change, given.at)?))
}

/// `remove_icon_set`: a set and its icons out of the workspace, as "Remove from the workspace" does.
fn remove_icon_set(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let args = parse_args(
        "remove_icon_set",
        &object(vec![("prefix", part(40.0))]),
        args,
    )?;
    let prefix = text(&args, "prefix").unwrap_or("");
    let ws = session.opened()?.workspace;
    if !(ws.icon_sets.iter().flatten()).any(|set| set.prefix == prefix) {
        return refused(format!(
            "This workspace holds no icon set with the prefix \"{prefix}\". search_icons says where an icon is."
        ));
    }
    let change = json!({ "type": "iconSetRemoved", "prefix": prefix });
    Ok(changed(session.commit(&change, given.at)?))
}

/// A set's prefix, or an icon's name in it, as a tool takes it.
fn part(max: f64) -> Schema {
    Schema::Matching {
        trim: false,
        pattern: (is_icon_part, ICON_PART),
        max: Some(max),
    }
}

fn import_schema() -> Schema {
    let longer = || Schema::Str {
        trim: false,
        min: Some(1.0),
        max: None,
    };
    let set = object(vec![
        ("prefix", part(40.0)),
        ("name", Schema::text(Some(1.0), 120.0)),
        ("licence", Schema::text(Some(1.0), 120.0)),
        ("author", Schema::text(None, 120.0).optional()),
    ]);
    let icons = Schema::Array {
        item: Box::new(object(vec![("name", part(200.0)), ("svg", longer())])),
        min: Some(1.0),
        max: Some(1000.0),
        refines: Vec::new(),
    };
    Schema::Object {
        fields: vec![
            ("set", set.optional()),
            ("icons", icons.optional()),
            ("iconify", longer().optional()),
        ],
        refines: vec![
            (one_of_them, "Give icons or iconify, one of them."),
            (fit_a_call, "Send at most 256 KB of icons a call."),
            (named_once, "Use each name once."),
        ],
    }
}

fn one_of_them(args: &Value) -> bool {
    args.get("icons").is_some() != args.get("iconify").is_some()
}

/// The icons given, each a name and a picture.
fn given_icons(args: &Value) -> Vec<(&str, &str)> {
    let icons = args.get("icons").and_then(Value::as_array);
    let icons = icons.into_iter().flatten();
    let said = icons.map(|icon| (icon.get("name"), icon.get("svg")));
    said.filter_map(|(name, svg)| Some((name?.as_str()?, svg?.as_str()?)))
        .collect()
}

fn fit_a_call(args: &Value) -> bool {
    let set = args.get("iconify").and_then(Value::as_str);
    let icons = given_icons(args).into_iter().map(|(_, svg)| svg);
    icons.chain(set).map(js::length).sum::<usize>() <= MAX_ICONS_EVENT
}

fn named_once(args: &Value) -> bool {
    let mut seen = std::collections::HashSet::new();
    given_icons(args).iter().all(|(name, _)| seen.insert(*name))
}

/// The set the icons come under: what an Iconify set says of itself, each part given said over it.
/// None where the prefix, the name or the licence is not said.
fn set_details(read: Option<&IconSetInfo>, set: Option<&Value>) -> Option<Value> {
    let part = |key: &str, own: Option<&str>| {
        let given = set.and_then(|set| set.get(key)).and_then(Value::as_str);
        let said = given.or(own).filter(|said| !said.is_empty());
        said.map(|said| json!(said))
    };
    Some(event(vec![
        ("prefix", Some(part("prefix", read.map(|r| &*r.prefix))?)),
        ("name", Some(part("name", read.map(|r| &*r.name))?)),
        ("licence", Some(part("licence", read.map(|r| &*r.licence))?)),
        (
            "author",
            part("author", read.and_then(|r| r.author.as_deref())),
        ),
    ]))
}

fn import_icons(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let args = Value::Object(parse_args("import_icons", &import_schema(), args)?);
    let read = match args.get("iconify").and_then(Value::as_str) {
        Some(set) => read_iconify(set, "set.json"),
        None => {
            let named = given_icons(&args).into_iter();
            let files: Vec<(String, &str)> = named
                .map(|(name, svg)| (format!("{name}.svg"), svg))
                .collect();
            let files: Vec<(&str, &str)> = files.iter().map(|(n, svg)| (&**n, *svg)).collect();
            read_icon_files(&files)
        }
    };
    let read = read.map_err(|unread| match unread {
        Unread::Refused(words) => Fault::Refused(words),
        Unread::Unported(why) => Fault::Unported(why.into()),
    })?;
    let Some(details) = set_details(read.details.as_ref(), args.get("set")) else {
        return refused("Name the set: give set with its prefix, name and licence.");
    };
    let skipped = read.skipped.iter();
    let skipped: Vec<String> = skipped
        .map(|(name, why)| format!("{name}: {why}"))
        .collect();
    if read.icons.is_empty() {
        return refused(format!("No icon could be cleaned. {}", skipped.join(" ")));
    }
    let mut names: Vec<String> = read.icons.keys().cloned().collect();
    crate::js::sort_by(&mut names, |a, b| js::utf16_cmp(a, b));
    let icons = Value::Object(read.icons);
    if let Some(problem) = import_problem(&session.opened()?.workspace, &details, &icons) {
        return refused(problem);
    }
    let prefix = text(details.as_object().expect("made above"), "prefix").unwrap_or("");
    let brought: Vec<String> = names
        .iter()
        .map(|name| format!("{prefix}:{name}"))
        .collect();
    let change = json!({ "type": "iconsImported", "set": details, "icons": icons });
    if !session.commit(&change, given.at)? {
        return Ok(changed(false));
    }
    Ok(event(vec![
        ("icons", Some(json!(brought))),
        ("skipped", (!skipped.is_empty()).then(|| json!(skipped))),
    ]))
}
