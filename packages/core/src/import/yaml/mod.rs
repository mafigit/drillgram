//! YAML as the web app reads it for an import, which is as the npm package `yaml` reads it
//! (2.9.1, its reading half: `parseDocument` with `merge` and without unique keys, and `toJS`).
//! Ported from that package, copyright Eemeli Aro and others, ISC licence (LICENSES/ISC.txt).
//!
//! No crate: whoever pastes a file that is wrong is told in that package's words what is wrong
//! and on which line, and what is right it reads by rules of its own where YAML leaves them open
//! or people write what YAML does not allow. No crate agrees with it on either.
//!
//! The steps are the package's: `lexer` cuts the text, `parser` puts a tree of it together that
//! still holds every character, `compose` makes nodes of that and says what is wrong, `scalars`
//! says what a scalar is, `values` what the document comes to. Left out is what no answer shows:
//! comments, warnings, writing YAML, YAML 1.1 and tags beyond the core schema (given up).

mod compose;
mod lexer;
mod parser;
mod scalars;
mod values;

use super::pattern::give_up;
use compose::Composer;
pub(super) use compose::{Node, NodeId, What};
use parser::{Parser, SIGNS};
pub(super) use scalars::Scalar;
pub(super) use values::{Js, Values};

/// The first document of a text.
pub(super) struct Yaml {
    pub(super) nodes: Vec<Node>,
    /// None when the text has no document.
    pub(super) contents: Option<NodeId>,
    lines: Vec<usize>,
}

/// Why the package does not take a text: its words, and the line they are said of.
pub(super) struct Wrong {
    pub(super) words: String,
    pub(super) line: usize,
}

/// `LineCounter.linePos`, its line; 0 before the first.
fn line_of(lines: &[usize], offset: usize) -> usize {
    let low = lines.partition_point(|start| *start < offset);
    if lines.get(low) == Some(&offset) {
        low + 1
    } else {
        low
    }
}

/// `parseDocument`.
pub(super) fn read(text: &str) -> Result<Yaml, Wrong> {
    let mut units: Vec<u16> = text.encode_utf16().collect();
    let end = units.len();
    units.extend(SIGNS);
    let mut parser = Parser::new(&units, Composer::new(&units));
    parser.parse();
    if parser.too_deep {
        give_up("YAML too deep in one another");
    }
    let mut made = parser.taker;
    made.end(end);
    if let Some(error) = made.wrong.first() {
        if error.said.half {
            give_up("words of an error with half a character");
        }
        return Err(Wrong {
            words: error.said.text.clone(),
            line: line_of(&parser.lines, error.offset),
        });
    }
    if made.half {
        give_up("half of a character by its code");
    }
    Ok(Yaml {
        contents: made.read.map(|read| read.contents),
        nodes: made.nodes,
        lines: parser.lines,
    })
}

impl Yaml {
    pub(super) fn line(&self, node: NodeId) -> usize {
        line_of(&self.lines, self.nodes[node].offset())
    }

    /// `Document.toJS`: the value, or the words the package throws.
    pub(super) fn value(&self) -> Result<(Js, Values), String> {
        self.contents.map_or_else(
            || Ok((Js::Null, Values::default())),
            |contents| values::read(&self.nodes, contents),
        )
    }
}
