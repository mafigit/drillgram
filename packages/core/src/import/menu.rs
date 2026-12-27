//! What a client's import asks beside the readers and the tools that bring a diagram in (#105), as the
//! web's dialog goes by it (apps/web `components/ImportMenu.vue`): the formats its menu offers
//! (`lib/importFormats.ts`), which files of a folder or a pick are read as SysML v2
//! (`lib/sysmlImport.ts`), what a text is read as whichever format was chosen, and why SysML v2 did
//! not come in (`lib/pastedKind.ts`), and a text too long to show in the field (J197), all in the
//! web's words.

use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::pattern::{begin, given_up};
use super::{NotRead, asked, mermaid, plantuml, sniff, told};
use crate::js::utf16_cmp;

/// A format of the menu (`ImportFormat`).
struct Format {
    id: &'static str,
    name: &'static str,
    group: &'static str,
    hint: &'static str,
    /// The endings of its files.
    accept: &'static [&'static str],
    /// What stands in the empty field.
    example: &'static str,
}

const TEXT: &str = "Text";
const TOOLS: &str = "From other tools";

/// `IMPORT_FORMATS`, in the menu's order.
const FORMATS: &[Format] = &[
    Format {
        id: "mermaid",
        name: "Mermaid",
        group: TEXT,
        hint: "C4, flowchart, class, state, sequence",
        accept: &[".mmd", ".mermaid", ".md", ".txt"],
        example: "C4Context\n  Person(customer, \"Customer\")\n  System(shop, \"Online Shop\")\n  Rel(customer, shop, \"Places orders in\")",
    },
    Format {
        id: "d2",
        name: "D2",
        group: TEXT,
        hint: "Written by any tool",
        accept: &[".d2", ".txt"],
        example: "vars: {\n  c4-level: context\n}\n\"customer\": \"Customer\\n[Person]\" {\n}",
    },
    Format {
        id: "plantuml",
        name: "PlantUML",
        group: TEXT,
        hint: "UML: class, sequence, state, activity",
        accept: &[".puml", ".plantuml", ".pu", ".iuml", ".wsd", ".txt"],
        example: "@startuml\nclass Order {\n  +total : Money\n}\nOrder *-- LineItem\n@enduml",
    },
    Format {
        id: "compose",
        name: "Docker Compose",
        group: TEXT,
        hint: "Services become containers",
        accept: &[".yaml", ".yml", ".txt"],
        example: "name: shop\nservices:\n  api:\n    image: acme/api:1.4\n    depends_on: [db]\n  db:\n    image: postgres:16",
    },
    Format {
        id: "excalidraw",
        name: "Excalidraw",
        group: TOOLS,
        hint: "A drawing, or copied elements",
        accept: &[".excalidraw", ".json", ".md", ".txt"],
        example: "{\n  \"type\": \"excalidraw\",\n  \"elements\": [ … ]\n}",
    },
    Format {
        id: "drawio",
        name: "draw.io",
        group: TOOLS,
        hint: "A diagram, or copied shapes",
        accept: &[".drawio", ".dio", ".svg", ".png", ".xml", ".txt"],
        example: "<mxfile>\n  <diagram name=\"Page-1\">…</diagram>\n</mxfile>",
    },
    Format {
        id: "xmi",
        name: "XMI",
        group: TOOLS,
        hint: "UML from Cameo, Papyrus or EA",
        accept: &[".xmi", ".xml", ".uml"],
        example: "<?xml version=\"1.0\"?>\n<xmi:XMI xmlns:xmi=\"http://www.omg.org/spec/XMI/20131001\" xmlns:uml=\"http://www.omg.org/spec/UML/20161101\">\n  <uml:Model xmi:id=\"m\" name=\"Shop\">…</uml:Model>\n</xmi:XMI>",
    },
    Format {
        id: "sysml",
        name: "SysML v2",
        group: TOOLS,
        hint: "Packages, parts, ports and attributes",
        accept: &[".sysml", ".txt"],
        example: "package Vehicles {\n    part def Vehicle {\n        attribute mass : Real;\n        part engine : Engine;\n    }\n    part def Engine;\n}",
    },
];

fn formats() -> Value {
    let formats: Vec<Value> = (FORMATS.iter())
        .map(|one| {
            json!({ "id": one.id, "name": one.name, "group": one.group, "hint": one.hint, "accept": one.accept, "example": one.example })
        })
        .collect();
    json!({ "formats": formats })
}

/// `isSysmlFileName`: a `.sysml` file, in no hidden folder and not hidden itself.
fn is_sysml_file(path: &str) -> bool {
    let ending = path.len().checked_sub(".sysml".len());
    ending
        .and_then(|at| path.get(at..))
        .is_some_and(|end| end.eq_ignore_ascii_case(".sysml"))
        && !path.split('/').any(|part| part.starts_with('.'))
}

/// `sysmlFilesPicked`: the places of the files read as one model, in the order they are read in
/// (`sysmlFileOrder`); the one picked alone, which goes into the field; or why there is none to read.
fn sysml_files(names: &[String], folder: bool) -> Value {
    if !folder && names.len() == 1 {
        return json!({ "field": 0 });
    }
    let mut read: Vec<usize> = (0..names.len())
        .filter(|at| is_sysml_file(&names[*at]))
        .collect();
    read.sort_by(|a, b| utf16_cmp(&names[*a], &names[*b]));
    if !read.is_empty() {
        return json!({ "read": read });
    }
    json!({ "refused": if folder {
        "This folder has no .sysml file in it, nor in its folders."
    } else {
        "None of these is a .sysml file."
    } })
}

/// `readAs`: the format the dialog reads a text as, whichever was chosen, asked in its order.
fn read_as(format: &'static str, text: &str) -> &'static str {
    let not_xmi = format != "xmi";
    if format == "sysml" || (not_xmi && sniff::is_sysml(text)) {
        "sysml"
    } else if format == "plantuml" || (not_xmi && sniff::is_plantuml(text)) {
        "plantuml"
    } else if format == "drawio" || sniff::is_drawio(text) {
        "drawio"
    } else if format == "excalidraw" || (not_xmi && sniff::is_excalidraw(text)) {
        "excalidraw"
    } else if format == "d2" && mermaid::is_other_than_c4(text) {
        "mermaid"
    } else {
        format
    }
}

/// Why the dialog refuses a text for what it is, before it is read as `format`: a kind of Mermaid
/// that is not read or C4 given as D2 (`notWhatWasChosen`); and a diagram of draw.io's where PlantUML
/// was chosen, which the tool `import_diagram` would take for draw.io's, in the words of PlantUML's reader.
fn refused(format: &str, text: &str) -> Result<Option<String>, NotRead> {
    match format {
        "mermaid" | "d2" => Ok(mermaid::not_what_was_chosen(format, text)),
        "plantuml" if sniff::is_drawio(text) => match told(plantuml::read(text).map(|_| ())) {
            Ok(()) => Err(NotRead::Unported(
                "a diagram of draw.io's that reads as PlantUML".into(),
            )),
            Err(NotRead::Refused(words)) => Ok(Some(words)),
            Err(not) => Err(not),
        },
        _ => Ok(None),
    }
}

fn text_read_as(chosen: &str, text: &str) -> Value {
    let named = |id: &str| FORMATS.iter().find(|one| one.id == id);
    let Some(chosen) = named(chosen) else {
        return json!({ "error": format!("no format {chosen}") });
    };
    let id = read_as(chosen.id, text);
    let refused = match refused(id, text) {
        // A pattern given up on the way makes what was told apart by it a guess.
        _ if given_up().is_some() => return json!({ "unported": given_up() }),
        Err(NotRead::Unported(why)) => return json!({ "unported": why }),
        Err(NotRead::Refused(words)) => Some(words),
        Ok(refused) => refused,
    };
    let mut answer = Map::new();
    answer.insert("as".into(), json!(id));
    answer.insert("name".into(), json!(named(id).map(|one| one.name)));
    if let Some(words) = refused {
        answer.insert("refused".into(), json!(words));
    }
    Value::Object(answer)
}

/// `sysmlRefused`: why SysML v2 did not come in, for the field, after what its reader `said`;
/// without `text`, of files. A text named in place of the field (`shown`) by its `name`; `file`: the
/// text is a file's, read to tell whether it starts SysML, and the file is what is to be mended.
fn sysml_refused(said: &str, text: Option<&str>, name: Option<&str>, file: bool) -> Value {
    if text.is_some_and(|text| !sniff::is_sysml(text)) {
        return json!({ "says": "This does not read as SysML v2: a model starts with a package or a definition, as \"package Robots {\" or \"part def Arm;\" do. Nothing was imported." });
    }
    let what = if text.is_some() && !file {
        "text"
    } else {
        "file"
    };
    let said = name.map_or_else(|| said.to_string(), |name| line_named(said, name));
    json!({ "says": format!("{said} Nothing was imported: mend the {what} and import it again.") })
}

/// Past this many UTF-16 units a text is not put into the field (J197): it is named in its place and
/// read whole, as a longer one held the screen still while it was laid out.
const SHOWN_AT_MOST: usize = 50_000;

/// `shown`: a text read for the field goes into it, or is named in its place with its size: a file
/// by its `name` and its `bytes` on disk, a paste as "Pasted text" by its UTF-16 units.
fn shown(text: &str, file: Option<(&str, u64)>) -> Value {
    let units = text.encode_utf16().count();
    if units <= SHOWN_AT_MOST {
        return json!({ "field": true });
    }
    let named = match file {
        Some((name, bytes)) => {
            json!({ "says": "This file is read whole. Its text is too long to show here:", "list": "File", "name": name, "size": size(bytes) })
        }
        None => {
            json!({ "says": "This text is read whole. It is too long to show here:", "list": "Text", "name": "Pasted text", "size": size(units as u64) })
        }
    };
    json!({ "named": named })
}

/// A size by 1000: whole KB, at least 1, below 999,500; from there MB with one decimal, without
/// ".0". Halves go up.
fn size(bytes: u64) -> String {
    if bytes < 999_500 {
        return format!("{} KB", ((bytes + 500) / 1000).max(1));
    }
    let tenths = (bytes + 50_000) / 100_000;
    match tenths % 10 {
        0 => format!("{} MB", tenths / 10),
        tenth => format!("{}.{tenth} MB", tenths / 10),
    }
}

/// What a named text's refusal says: a leading "Line N" says its name, as "shop.puml, line 3: …";
/// words without a line stay as they are.
fn line_named(said: &str, name: &str) -> String {
    match said.strip_prefix("Line ") {
        Some(rest) if rest.starts_with(|c: char| c.is_ascii_digit()) => {
            format!("{name}, line {rest}")
        }
        _ => said.to_string(),
    }
}

/// What an import asks, by `do`: `formats` → `{formats: [{id, name, group, hint, accept, example}]}`;
/// `sysmlFiles` `{names, folder}` → `{read: places}`, `{field: place}` or `{refused: words}`; `readAs`
/// `{format, text}` → `{as, name, refused?}`; `sysmlRefused` `{said, text?, name?, file?}` → `{says}`; `shown`
/// `{text, name?, bytes?}` → `{field: true}` or `{named: {says, list, name, size}}`; `named` `{said,
/// name}` → `{says}`; `fieldAtMost` → `{units}`, the most `shown` puts into the field. `{unported: why}`
/// for a text the core cannot tell.
pub fn rule_json(input: &str) -> String {
    #[derive(Deserialize)]
    struct Asked {
        r#do: String,
        names: Option<Vec<String>>,
        folder: Option<bool>,
        format: Option<String>,
        text: Option<String>,
        said: Option<String>,
        name: Option<String>,
        bytes: Option<u64>,
        file: Option<bool>,
    }
    let asked: Asked = match asked(input) {
        Ok(asked) => asked,
        Err(answer) => return answer,
    };
    begin();
    let answer = match (asked.r#do.as_str(), &asked) {
        ("formats", _) => formats(),
        ("fieldAtMost", _) => json!({ "units": SHOWN_AT_MOST }),
        (
            "sysmlFiles",
            Asked {
                names: Some(names),
                folder: Some(folder),
                ..
            },
        ) => sysml_files(names, *folder),
        (
            "readAs",
            Asked {
                format: Some(format),
                text: Some(text),
                ..
            },
        ) => text_read_as(format, text),
        (
            "sysmlRefused",
            Asked {
                said: Some(said),
                text,
                name,
                file,
                ..
            },
        ) => sysml_refused(
            said,
            text.as_deref(),
            name.as_deref(),
            file.unwrap_or(false),
        ),
        (
            "shown",
            Asked {
                text: Some(text),
                name: Some(name),
                bytes: Some(bytes),
                ..
            },
        ) => shown(text, Some((name, *bytes))),
        (
            "shown",
            Asked {
                text: Some(text),
                name: None,
                bytes: None,
                ..
            },
        ) => shown(text, None),
        (
            "named",
            Asked {
                said: Some(said),
                name: Some(name),
                ..
            },
        ) => json!({ "says": line_named(said, name) }),
        (asked, _) => json!({ "error": format!("an import asks no {asked} like this") }),
    };
    match given_up() {
        Some(why) => json!({ "unported": why }).to_string(),
        None => answer.to_string(),
    }
}
