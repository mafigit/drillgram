//! What the icon picker of a card offers, for a native editor (#105), as apps/web `session/iconMenu.ts`
//! has it: the tabs of the sets, the app's and custom ones, what a search finds and in which order,
//! how much of it is shown, and its words (J36, J76, #104). Each icon says what `set_box_icons` takes
//! once it is pressed. The agents' own search is `icon_tools.rs`'s.

use serde_json::{Map, Value, json};

use super::Fault;
use super::box_menus::box_asked;
use super::client::{AppIcon, Library, app_icons, want_app_icons, wanted};
use super::icon_tools::{CatalogueSet, catalogue_sets};
use crate::boxes::is_sticky_note;
use crate::model::Workspace;
use crate::{js, locale};

/// `ICON_SETS`: the sets of the app's own icons, in the order of their tabs.
const ICON_SETS: [(&str, &str); 7] = [
    ("brands", "Brands and tools"),
    ("community", "Community"),
    ("aws", "AWS"),
    ("azure", "Azure"),
    ("gcp", "Google Cloud"),
    ("k8s", "Kubernetes"),
    ("cloudflare", "Cloudflare"),
];
/// How many icons are listed at most (`ICONS_SHOWN`).
const SHOWN: usize = 72;

/// `ICON_WORDS`.
fn words() -> Value {
    json!({
        "title": "Icons",
        "search": "Find an icon",
        "hint": "Find an icon: PostgreSQL, S3, Cloudflare…",
        "sets": "Icon set",
        "import": "Import icons…",
        "loading": "Loading the icons…",
        "none": "No icon found.",
        "remove": {
            "workspace": "Remove from the workspace",
            "browser": "Remove from this browser",
            "space": "Remove from the space",
        },
        "licences": "Icons from theSVG and, for its products, from Cloudflare's documentation; shown unchanged, each under its own licence (point at an icon to see it). AWS icons: CC BY-ND 2.0. Cloudflare icons: CC BY 4.0, © Cloudflare, Inc. Names and logos are trademarks of their owners. Imported sets: each under the licence it says.",
    })
}

/// The label of one of the app's sets.
fn label_of(set: &str) -> Option<&'static str> {
    let known = ICON_SETS.iter().find(|(key, _)| *key == set);
    known.map(|(_, label)| *label)
}

/// `customKey`: the key of a custom set's tab.
fn key_of(set: &CatalogueSet) -> String {
    format!("custom:{}", set.prefix)
}

/// `setWords`: a custom set in words, its name, licence and author.
fn told(set: &CatalogueSet) -> String {
    let licence = match set.licence.as_str() {
        "" => "no licence said",
        licence => licence,
    };
    let author = set.author().map(|author| format!(" · by {author}"));
    format!("{} · {licence}{}", set.name, author.unwrap_or_default())
}

/// `catalogueSets`: the sets of the workspace and of the client's libraries, by name whatever its
/// case, then by prefix, with the names of each in order. Unlike the agents' tool it refuses no name.
fn custom_sets(ws: &Workspace, libraries: &[Library]) -> Vec<CatalogueSet> {
    let mut sets = catalogue_sets(ws, libraries);
    for set in &mut sets {
        if (ws.icon_sets.iter().flatten()).any(|held| held.prefix == set.prefix) {
            set.places.insert(0, "workspace".into());
        }
        js::sort_by(&mut set.names, |a, b| js::utf16_cmp(a, b));
    }
    sets.sort_by_cached_key(|set| {
        (
            locale::order(&js::lower(&set.name)),
            locale::order(&set.prefix),
        )
    });
    sets
}

/// An icon a search looks at, in what it is found by.
enum Icon<'a> {
    App(&'a AppIcon),
    Custom(&'a CatalogueSet, &'a str, String),
}

impl Icon<'_> {
    fn name(&self) -> &str {
        match self {
            Icon::App(icon) => &icon.name,
            Icon::Custom(_, _, whole) => whole,
        }
    }

    /// What it is called: its title, or a custom icon's whole name.
    fn title(&self) -> &str {
        match self {
            Icon::App(icon) => &icon.title,
            Icon::Custom(_, _, whole) => whole,
        }
    }

    /// Its name under it: with its set chosen without the set's name in front, the room is short.
    fn short(&self, chosen: Option<&str>) -> &str {
        match self {
            Icon::App(icon) => (label_of(&icon.set).filter(|_| chosen == Some(&icon.set)))
                .and_then(|label| icon.title.strip_prefix(label)?.strip_prefix(' '))
                .filter(|rest| !rest.is_empty())
                .unwrap_or(&icon.title),
            Icon::Custom(_, name, _) => name,
        }
    }

    /// As the picker lists it (`IconEntry`), with whether the box has it and what pressing it sets.
    fn listed(&self, chosen: Option<&str>, attached: &[String]) -> Value {
        let (set, said, custom) = match self {
            Icon::App(icon) => {
                let label = label_of(&icon.set).unwrap_or(&icon.set);
                let said = format!("{} · {label} · {}", icon.title, icon.licence);
                (icon.set.clone(), said, false)
            }
            Icon::Custom(set, _, whole) => (key_of(set), format!("{whole} · {}", told(set)), true),
        };
        let name = self.name();
        let has = attached.iter().any(|icon| icon == name);
        // A card carries one, and pressed again it goes.
        let to: Vec<&str> = if has {
            let rest = attached.iter().filter(|icon| *icon != name);
            rest.map(String::as_str).collect()
        } else {
            vec![name]
        };
        json!({
            "name": name,
            "title": self.title(),
            "set": set,
            "short": self.short(chosen),
            "said": said,
            "custom": custom,
            "attached": has,
            "to": to,
        })
    }
}

/// `iconsFound`: how many icons of the tab have every word, in the title or the name, and the first
/// of them: what the box has, then what starts with what was typed. Only those shown are kept.
fn found<'a>(
    icons: impl Iterator<Item = Icon<'a>>,
    attached: &[String],
    text: &str,
    chosen: Option<&str>,
) -> (usize, Vec<Icon<'a>>) {
    let typed = js::lower(text);
    let words: Vec<&str> = (typed.split(js::is_space))
        .filter(|word| !word.is_empty())
        .collect();
    let first = js::lower(js::trim(text));
    let mut count = 0;
    let mut ranked: [Vec<Icon>; 4] = Default::default();
    for icon in icons {
        let title = js::lower(icon.title());
        let has = |word: &&str| title.contains(*word) || icon.name().contains(*word);
        if !words.iter().all(has) {
            continue;
        }
        count += 1;
        let on_box = attached.iter().any(|one| one == icon.name());
        let starts = !first.is_empty() && js::lower(icon.short(chosen)).starts_with(&first);
        let rank = &mut ranked[usize::from(!on_box) * 2 + usize::from(!starts)];
        if rank.len() < SHOWN {
            rank.push(icon);
        }
    }
    let shown = ranked.into_iter().flatten().take(SHOWN);
    (count, shown.collect())
}

/// A text the question may have; refused where it is something else.
fn text_asked<'v>(asked: &'v Value, key: &str) -> Result<Option<&'v str>, Fault> {
    match &asked[key] {
        Value::Null => Ok(None),
        Value::String(text) => Ok(Some(text)),
        _ => Err(Fault::Refused(format!(
            "Icons are asked with {key} as a text."
        ))),
    }
}

/// `iconMenu`: `{box, text?, set?, iconSets?}` → what the picker shows for a box: `iconSets` the
/// client's libraries of custom icons, as it gives them to the tools; the workspace's own sets are in
/// it without. `null` for a sticky note, which carries no icon.
pub(super) fn icons(ws: &Workspace, asked: &Value) -> Result<Value, Fault> {
    let on = box_asked(ws, asked)?;
    let text = text_asked(asked, "text")?.unwrap_or_default();
    let set = text_asked(asked, "set")?;
    let libraries: Vec<Library> = match &asked["iconSets"] {
        Value::Null => Vec::new(),
        sets => js::read(sets)
            .ok_or_else(|| Fault::Refused("These are no libraries of icons.".into()))?,
    };
    if is_sticky_note(Some(on)) {
        return Ok(Value::Null);
    }
    let app = wanted(app_icons(), want_app_icons())?;
    let custom = custom_sets(ws, &libraries);
    let own = set.and_then(|asked| custom.iter().find(|one| key_of(one) == asked));
    // A custom set that is there no more is none.
    let set = set.filter(|asked| own.is_some() || !asked.starts_with("custom:"));

    let of_app = (app.iter())
        .filter(|icon| set.is_none_or(|set| icon.set == set))
        .map(Icon::App);
    let of_sets = (custom.iter())
        .filter(|one| set.is_none() || own.is_some_and(|own| own.prefix == one.prefix))
        .flat_map(|one| {
            let whole = |name: &String| format!("{}:{name}", one.prefix);
            (one.names.iter()).map(move |name| Icon::Custom(one, name, whole(name)))
        });
    let attached = on.icons.as_deref().unwrap_or_default();
    let (count, shown) = found(of_app.chain(of_sets), attached, text, set);

    let mut tabs = vec![json!({ "name": "All" })];
    tabs.extend((ICON_SETS.iter()).map(|(set, name)| json!({ "set": set, "name": name })));
    tabs.extend((custom.iter()).map(|one| json!({ "set": key_of(one), "name": one.name })));
    let mut menu = Map::new();
    menu.insert("tabs".into(), tabs.into());
    if let Some(set) = set {
        menu.insert("set".into(), json!(set));
    }
    if let Some(own) = own {
        let chosen = json!({ "prefix": own.prefix, "says": told(own), "places": own.places });
        menu.insert("chosen".into(), chosen);
    }
    menu.insert("count".into(), json!(count));
    let listed: Vec<Value> = (shown.iter())
        .map(|icon| icon.listed(set, attached))
        .collect();
    menu.insert("icons".into(), listed.into());
    if count > SHOWN {
        let more = format!("{SHOWN} of {count} shown. Type more to narrow them down.");
        menu.insert("more".into(), json!(more));
    }
    menu.insert("words".into(), words());
    Ok(Value::Object(menu))
}
