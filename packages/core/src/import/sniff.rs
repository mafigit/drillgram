//! What a text given to an import is, before a reader takes it: the tests of the web app
//! (`lib/pastedKind.ts`) and of the readers of the other formats, by the first words.

use super::pattern::pattern;
use crate::js::{is_space, trim};

fn trim_start(text: &str) -> &str {
    text.trim_start_matches(is_space)
}

/// `isDrawioText` (`diagram/drawio.ts`): a file or a model of draw.io's, or a picture that holds one.
pub(crate) fn is_drawio(text: &str) -> bool {
    let start = trim_start(text);
    if !start.starts_with('<') {
        return false;
    }
    let start = pattern!(r"^<\?xml[^>]*\?>\s*").replace(start, |_| String::new());
    let start = pattern!(
        r"^(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>)\s*)*",
        "i"
    )
    .replace(&start, |_| String::new());
    if pattern!(r"^<(?:mxfile|mxGraphModel)[\s>/]").test(&start) {
        return true;
    }
    pattern!(r"^<svg\b[^>]*>").exec(&start).is_some_and(|svg| {
        pattern!(r#"\scontent\s*=\s*(["'])\s*&lt;mxfile[\s&/]"#).test(svg.whole())
    })
}

/// `isExcalidrawText` (`diagram/excalidraw.ts`): a drawing or a copy of Excalidraw's, or a note of
/// its plugin for Obsidian.
pub(crate) fn is_excalidraw(text: &str) -> bool {
    let start = trim_start(text);
    if start.starts_with('{') {
        let mut units = 0;
        // `start.slice(0, 2000)`: half a character at its end is none of what is looked for.
        let near = start.char_indices().find(|(_, c)| {
            units += c.len_utf16();
            units > 2000
        });
        let near = &start[..near.map_or(start.len(), |(at, _)| at)];
        return pattern!(r#"^\{\s*"type"\s*:\s*"excalidraw(?:\/clipboard)?""#).test(start)
            || pattern!(r#""type"\s*:\s*"excalidraw(?:\/clipboard)?""#).test(near);
    }
    start.starts_with("---") && pattern!(r"^---\s*\n[\s\S]*?excalidraw-plugin\s*:").test(start)
}

/// `firstStatement` (`uml/plantumlReadLines.ts`): the index of the first line that says something,
/// after blank lines, comments and a Markdown fence.
pub(crate) fn first_statement(text: &str) -> Option<usize> {
    let mut in_block = false;
    text.split('\n').position(|line| {
        // The lines end at `\r?\n`: a `\r` before the end is trimmed as well.
        let mut line = trim(line);
        if in_block {
            let Some((_, rest)) = line.split_once("'/") else {
                return false;
            };
            in_block = false;
            line = trim(rest);
        }
        while let Some(comment) = line.strip_prefix("/'") {
            match comment.split_once("'/") {
                Some((_, rest)) => line = trim(rest),
                None => {
                    in_block = true;
                    line = "";
                }
            }
        }
        !(line.is_empty() || line.starts_with('\'') || line.starts_with("```"))
    })
}

/// `startOf`: the kind of diagram a `@start…` line opens, in lower case; none for another line.
pub(crate) fn start_of(line: &str) -> Option<String> {
    pattern!(r"^@start([a-z_]*)\b", "i")
        .exec(trim(line))
        .map(|found| found.or(1).to_ascii_lowercase())
}

/// `isPlantUmlText` (`diagram/plantuml.ts`): whether the first line that says something opens a
/// diagram of PlantUML's; the whole line, so none that a comment stands before.
pub(crate) fn is_plantuml(text: &str) -> bool {
    first_statement(text)
        .and_then(|at| text.split('\n').nth(at))
        .is_some_and(|line| start_of(line).is_some())
}

/// `isSysmlText`: whether its first words, after notes and comments, start a member of a package of
/// SysML v2, and it says `;` or `{` somewhere.
pub(crate) fn is_sysml(text: &str) -> bool {
    let start = pattern!(r"^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*").replace(text, |_| String::new());
    start.contains([';', '{'])
        && pattern!(
            r"^(?:(?:public|private|protected|abstract|variation|individual|derived|constant|ref|in|out|inout|standard|library)\s+|#[\w']+\s+)*(?:package|import|alias|doc|comment|dependency|part|port|item|attribute|enum|occurrence|action|state|calc|constraint|requirement|concern|case|analysis|verification|use\s+case|view|viewpoint|rendering|metadata|connection|interface|allocation|flow)\b(?!\s*:(?!:))"
        )
        .test(&start)
}
