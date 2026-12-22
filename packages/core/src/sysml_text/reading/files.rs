//! A folder of SysML v2 files read as one model (`files.ts`, J150): one text, one file after the
//! other in the order of their paths, so that a name of one is found in another; where it does not
//! read, the error is the file's own.

use serde::Deserialize;
use serde_json::{Value, json};

use super::{Read, read_diagram};
use crate::js;
use crate::sysml_text::document::parse;
use crate::sysml_text::errors::{Fault, Unread, line_column};
use crate::sysml_text::parser::Language;

/// `SysmlFile`: its path in the folder and its text.
#[derive(Clone, Debug, Deserialize)]
pub struct File {
    pub name: String,
    pub text: String,
}

/// Why no text was read: what is wrong with it in a person's words, or why it is not ported.
#[derive(Debug, PartialEq)]
pub enum Refusal {
    Words(String),
    Unported(&'static str),
}

const HALF: Refusal = Refusal::Unported("an error that names half a character");

/// `sysmlProblemText`: where a text does not read, and why, on one line.
fn words(file: Option<&str>, (line, column): (usize, usize), message: &str) -> Refusal {
    Refusal::Words(match file {
        None => format!("Line {line}, column {column}: {message}"),
        Some(file) => format!("{file}, line {line}, column {column}: {message}"),
    })
}

fn refusal(file: Option<&str>, text: &str, unread: &Unread) -> Refusal {
    let place = line_column(text, unread.offset);
    let message = unread.message.as_deref();
    message.map_or(HALF, |message| words(file, place, message))
}

/// `readSysmlDiagram` in words: one text.
pub fn read_text(text: &str, context: &[&str]) -> Result<Read, Refusal> {
    read_diagram(text, context).map_err(|fault| match fault {
        Fault::Unread(unread) => refusal(None, text, &unread),
        Fault::Unported(why) => Refusal::Unported(why),
    })
}

/// `readSysmlFiles`: the files of a folder as one model, with where each starts on the source.
pub fn read_files(files: &[File], context: &[&str]) -> Result<Read, Refusal> {
    if files.is_empty() {
        let none = "There is no .sysml file to import.";
        return Err(Refusal::Words(none.to_string()));
    }
    // `joinSysmlFiles`
    let mut sorted: Vec<&File> = files.iter().collect();
    sorted.sort_by(|a, b| js::utf16_cmp(&a.name, &b.name));
    if sorted.windows(2).any(|two| two[0].name == two[1].name) {
        // The import refuses them before it reads; the reference would blame the last for the first.
        return Err(Refusal::Unported("a folder with two files of one name"));
    }
    let mut text = String::new();
    let mut starts = Vec::new();
    for file in &sorted {
        if !text.is_empty() && !text.ends_with(['\r', '\n']) {
            text.push('\n');
        }
        starts.push(text.len());
        text.push_str(&file.text);
    }
    let mut read = read_diagram(&text, context).map_err(|fault| match fault {
        Fault::Unread(unread) => blamed(&unread, &sorted, &starts),
        Fault::Unported(why) => Refusal::Unported(why),
    })?;
    let placed: Vec<Value> = (sorted.iter().zip(&starts))
        .map(|(file, start)| json!({ "name": file.name, "start": js::length(&text[..*start]) }))
        .collect();
    read.diagram["sysmlSource"]["files"] = Value::Array(placed);
    Ok(read)
}

/// `blamed`: the error of the first file that does not read alone; else the place where the text
/// together stopped, in the file it lies in.
fn blamed(unread: &Unread, files: &[&File], starts: &[usize]) -> Refusal {
    for file in files {
        match parse(&file.text, Language::Sysml) {
            Ok(_) => {}
            Err(Fault::Unread(own)) => return refusal(Some(&file.name), &file.text, &own),
            Err(Fault::Unported(why)) => return Refusal::Unported(why),
        }
    }
    let at = starts.iter().rposition(|start| *start <= unread.offset);
    let at = at.unwrap_or(0);
    let own = Unread {
        message: unread.message.clone(),
        offset: unread.offset - starts[at],
    };
    refusal(Some(&files[at].name), &files[at].text, &own)
}
