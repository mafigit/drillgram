//! What "Import icons…" says and allows, for a native editor (#105), as apps/web
//! `session/iconImport.ts` has it (J183, #104): the icons read of the files chosen, the set they come
//! in as, what is wrong with it, and the words of the dialog. Here they go into the workspace, by the
//! tool `import_icons`, whose arguments the answer has once the set can come in.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::Fault;
use crate::icons::{MAX_ICONS_EVENT, import_problem};
use crate::js;
use crate::model::Workspace;
use crate::svg_icon::{ReadIcons, Unread, icon_prefix_of, read_icon_files};

/// `LICENCES`: to choose from; a set's own joins them.
const LICENCES: [&str; 8] = [
    "Own work",
    "MIT",
    "Apache-2.0",
    "ISC",
    "BSD-3-Clause",
    "CC0-1.0",
    "CC-BY-4.0",
    "CC-BY-SA-4.0",
];
/// How many of the icons read are named (`NAMED`).
const NAMED: usize = 12;
/// The most icons one call of `import_icons` takes (`MAX_ICONS_CALL`).
const MAX_ICONS_CALL: usize = 1000;

/// The set as it stands in the fields (`IconSetForm`).
#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Form {
    name: String,
    /// Made of the name until it is typed.
    prefix: String,
    prefix_typed: bool,
    licence: String,
    author: String,
}

#[derive(Deserialize)]
struct File {
    name: String,
    text: String,
}

/// `wordsOf`: what stands between backticks is code.
fn words(prefix: &str) -> Value {
    let prefix = if prefix.is_empty() { "prefix" } else { prefix };
    json!({
        "title": "Import icons",
        "about": "SVG files, one icon each, or an Iconify set (`@iconify-json/…`). They go into the workspace, as a set.",
        "files": "SVG files or an Iconify set",
        "reading": "Reading and cleaning…",
        "skipped": "Left out",
        "name": "Name of the set",
        "prefix": "Prefix",
        "licence": "Licence",
        "licences": "Choose its licence",
        "author": "Author",
        "authorHint": "Where known",
        "cleaned": format!("Icons are cleaned before they come in: whatever could run or load from elsewhere is left out. A licence that allows no changes (such as CC BY-ND) does not allow passing cleaned icons on. Each icon is named `{prefix}:name`."),
        "cancel": "Cancel",
        "import": "Import",
    })
}

/// A whole number as `toLocaleString('en')` writes it: "1,001".
fn counted(count: usize) -> String {
    let digits = count.to_string();
    let groups: Vec<&str> = (digits.as_bytes().rchunks(3).rev())
        .filter_map(|group| std::str::from_utf8(group).ok())
        .collect();
    groups.join(",")
}

/// `readyWords`: what came of the files, in a sentence.
fn ready(read: &Result<ReadIcons, String>) -> String {
    let icons = match read {
        Err(words) => return words.clone(),
        Ok(read) => &read.icons,
    };
    if icons.is_empty() {
        return "No icon is ready.".into();
    }
    let mut names: Vec<&str> = icons.keys().map(String::as_str).collect();
    js::sort_by(&mut names, |a, b| js::utf16_cmp(a, b));
    let count = names.len();
    let are = match count {
        1 => "1 icon is".to_string(),
        _ => format!("{} icons are", counted(count)),
    };
    let more = match count.saturating_sub(NAMED) {
        0 => String::new(),
        more => format!(" and {more} more"),
    };
    names.truncate(NAMED);
    format!("{are} ready: {}{more}.", names.join(", "))
}

/// A part of the question, as its kind; nothing where it is not said, refused where it is another.
fn part<T: serde::de::DeserializeOwned + Default>(asked: &Value, key: &str) -> Result<T, Fault> {
    match &asked[key] {
        Value::Null => Ok(T::default()),
        said => js::read(said)
            .ok_or_else(|| Fault::Refused(format!("Icons are not imported with these {key}."))),
    }
}

/// `workspaceIconImport`: `{files?, form?, chosen?}`, the files each with `name` and `text`, `form` the
/// fields as they stand, `chosen` where the files were chosen just now, so that what a set says of
/// itself fills the fields → `{form, ready?, skipped, licences, problem?, take?, tab?, words}`.
pub(super) fn import(ws: &Workspace, asked: &Value) -> Result<Value, Fault> {
    let files: Vec<File> = part(asked, "files")?;
    let mut form: Form = part(asked, "form")?;
    let chosen: bool = part(asked, "chosen")?;

    let read = if files.is_empty() {
        None
    } else {
        let texts: Vec<(&str, &str)> = files.iter().map(|f| (&*f.name, &*f.text)).collect();
        Some(match read_icon_files(&texts) {
            Ok(read) => Ok(read),
            Err(Unread::Refused(words)) => Err(words),
            Err(Unread::Unported(why)) => return Err(Fault::Unported(why.into())),
        })
    };
    let ready = read.as_ref().map(ready);
    let read = read.and_then(Result::ok).unwrap_or_default();
    // An Iconify set goes as it is: its icons keep their names.
    let iconify = read.details.as_ref().map(|_| files[0].text.as_str());
    if let Some(details) = read.details.filter(|_| chosen) {
        form = Form {
            name: details.name,
            prefix: details.prefix,
            prefix_typed: true,
            licence: details.licence,
            author: details.author.unwrap_or_default(),
        };
    }
    if !form.prefix_typed {
        form.prefix = icon_prefix_of(&form.name).unwrap_or_default();
    }

    let (name, author) = (js::trim(&form.name), js::trim(&form.author));
    let filled = !name.is_empty() && !form.prefix.is_empty() && !form.licence.is_empty();
    let mut set = json!({ "prefix": form.prefix, "name": name, "licence": form.licence });
    if !author.is_empty() {
        set["author"] = json!(author);
    }
    let any = !read.icons.is_empty();
    let many = read.icons.len() > MAX_ICONS_CALL;
    let icons = Value::Object(read.icons);
    let problem = filled.then(|| {
        import_problem(ws, &set, &icons).or_else(|| match iconify {
            Some(text) if js::length(text) > MAX_ICONS_EVENT => {
                Some("This set is larger than 256 KB: choose a smaller one.".into())
            }
            None if many => Some("These are more than 1,000 icons: bring fewer at a time.".into()),
            _ => None,
        })
    });
    let problem = problem.flatten();

    let mut licences: Vec<&str> = LICENCES.to_vec();
    if !form.licence.is_empty() && !licences.contains(&&*form.licence) {
        licences.push(&form.licence);
    }
    let skipped = read.skipped.iter();
    let skipped: Vec<Value> = skipped
        .map(|(name, why)| json!({ "name": name, "reason": why }))
        .collect();
    let mut said = Map::new();
    said.insert("form".into(), json!(form));
    if let Some(ready) = ready {
        said.insert("ready".into(), ready.into());
    }
    said.insert("skipped".into(), skipped.into());
    said.insert("licences".into(), json!(licences));
    let takes = filled && problem.is_none() && any;
    if let Some(problem) = problem {
        said.insert("problem".into(), problem.into());
    }
    if takes {
        let mut take = json!({ "set": set });
        if let Some(text) = iconify {
            take["iconify"] = json!(text);
        } else {
            let icons = icons.as_object().into_iter().flatten();
            let icons = icons.map(|(name, svg)| json!({ "name": name, "svg": svg }));
            take["icons"] = icons.collect();
        }
        said.insert("take".into(), take);
        said.insert("tab".into(), format!("custom:{}", form.prefix).into());
    }
    said.insert("words".into(), words(&form.prefix));
    Ok(Value::Object(said))
}
