//! A text of another tool's read for an import (#119): what the tool `import_diagram`, the import
//! dialog and the session with no page read it as (`readDiagramText` of the web app and the readers
//! of `packages/model`). Text in; out the diagram as the reducer's `diagramImported` takes it, what
//! the reader left out, and the words of the report; or the words the reference refuses it with.
//!
//! Every reader gives a `Read` or a `Stop`, and may give up (`pattern::give_up`) where the
//! reference does what the core cannot say: the answer is then `{ "unported": why }`, never a guess.
//! Read so far: every kind of diagram of Mermaid's (`mermaid/`) and of PlantUML's (`plantuml/`) that
//! the reference reads, D2 (`d2/`), Docker Compose (`compose.rs`, its YAML in `yaml/`), Excalidraw's
//! drawings (`excalidraw/`), draw.io's diagrams (`drawio/`) and XMI (`xmi/`), whose answer is
//! another: it says where the boxes stood and counts what it left out. What they share is here:
//! `pattern` (JavaScript's regular expressions), `sniff` (what a text is), `colours`, `members` (a
//! classifier's features), `outline` (a communication diagram's interaction), `validate`, `report`,
//! `xml` (an XML document, for draw.io and XMI) and `drawn` (figures kept as drawn).

pub(crate) mod colours;
mod compose;
pub(crate) mod compose_drift;
mod d2;
mod drawio;
mod drawn;
mod excalidraw;
pub(crate) mod members;
pub mod menu;
mod mermaid;
mod outline;
mod pattern;
mod plantuml;
mod report;
mod sniff;
mod turning;
mod validate;
mod xmi;
mod xml;
mod yaml;

use serde::Deserialize;
use serde_json::{Map, Value, json};

pub(crate) use mermaid::transition_of;

use crate::from_text::from_text;
use crate::js::{inherited, value_string};
use pattern::{begin, give_up, given_up, pattern};

/// `validateDiagram` of a diagram to be written: why the reference refuses it, none when it takes it. An error
/// where it refuses in words the core does not have.
#[cfg(feature = "full")]
pub(crate) fn refusal(diagram: &Value) -> Result<Option<String>, String> {
    begin();
    let found = validate::problem(diagram);
    given_up().map_or(Ok(found), Err)
}

/// What a reader made of a text (`TextRead`).
struct Read {
    /// A `Diagram` of the model, its keys in the order the reference sets them.
    diagram: Value,
    /// What it left out, each in words: "2 click actions".
    left: Vec<String>,
    /// The language it was read as, which may be another than the one named.
    from: &'static str,
    /// The words of the whole report: what came in, how, and what was left out.
    report: String,
}

impl Read {
    /// Of a text, whose report is the model's `textReportText`.
    fn text(diagram: Value, left: Vec<String>, from: &'static str) -> Self {
        Self {
            report: report::text_report(&diagram, &left),
            diagram,
            left,
            from,
        }
    }
}

/// Why a reader stopped.
#[derive(Debug)]
enum Stop {
    /// The reference refuses the text, in these words (`DiagramFormatError`), at a line counted from 1.
    Refused { words: String, line: Option<usize> },
    /// The core does not read this.
    Unported(String),
}

impl Stop {
    fn at(words: impl Into<String>, line: usize) -> Stop {
        Stop::Refused {
            words: words.into(),
            line: Some(line),
        }
    }

    fn whole(words: impl Into<String>) -> Stop {
        Stop::Refused {
            words: words.into(),
            line: None,
        }
    }
}

/// An object under construction: a key that is not there is not written.
#[derive(Default)]
struct Fields(Map<String, Value>);

impl Fields {
    fn set(mut self, key: &str, value: impl Into<Value>) -> Self {
        self.0.insert(key.to_owned(), value.into());
        self
    }

    fn maybe(self, key: &str, value: Option<impl Into<Value>>) -> Self {
        match value {
            Some(value) => self.set(key, value),
            None => self,
        }
    }

    fn done(self) -> Value {
        Value::Object(self.0)
    }
}

/// `String(value)` of what JSON holds, or of nothing.
fn js_string(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(Value::Object(fields)) if fields.keys().any(|key| inherited(key)) => {
            give_up("an object with a function's name, said as text");
            String::new()
        }
        Some(value) => value_string(value),
    }
}

/// `JSON.parse`: none for what is no JSON. What JavaScript reads and Rust does not hold (half of a
/// character, a number beyond a double, more than 128 levels) gives the reading up.
fn parse_json(text: &str) -> Option<Value> {
    from_text(text)
        .map_err(|error| {
            let said = error.to_string();
            if [
                "surrogate",
                "unexpected end of hex escape",
                "number out of range",
                "recursion limit",
            ]
            .iter()
            .any(|words| said.contains(words))
            {
                give_up("JSON that JavaScript reads and the core does not");
            }
        })
        .ok()
}

/// `ELEMENT_ID.test(id)`.
fn is_element_id(id: &str) -> bool {
    id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && id.bytes().next().is_some_and(|b| !b.is_ascii_digit())
}

/// An id of ours for a name of a file's, before it is told apart from others: each UTF-16 unit that
/// an id cannot have as `_`, `prefix` before one that starts with none it may start with.
fn id_from(name: &str, prefix: &str) -> String {
    let mut base = String::with_capacity(name.len());
    for c in name.chars() {
        if c.is_ascii_alphanumeric() || c == '_' {
            base.push(c);
        } else {
            base.extend(std::iter::repeat_n('_', c.len_utf16()));
        }
    }
    if is_element_id(&base) {
        base
    } else {
        format!("{prefix}{base}")
    }
}

/// The ids given so far, upper and lower case alike.
#[derive(Default)]
struct Taken {
    ids: std::collections::HashSet<String>,
    /// The number to try next for a base: those below it are taken for good.
    next: std::collections::HashMap<String, usize>,
}

impl Taken {
    fn take(&mut self, id: &str) {
        self.ids.insert(crate::js::lower(id));
    }

    /// `base`, else `base_2`, `base_3` … with `between` before the number: the first that is free, taken.
    fn free(&mut self, base: &str, between: &str) -> String {
        if self.ids.insert(crate::js::lower(base)) {
            return base.to_owned();
        }
        let next = self.next.entry(base.to_owned()).or_insert(2);
        loop {
            let id = format!("{base}{between}{next}");
            *next += 1;
            if self.ids.insert(crate::js::lower(&id)) {
                return id;
            }
        }
    }
}

/// `source.slice(0, 20)`, for an error that quotes the start of a text.
fn quoted_start(text: &str) -> String {
    crate::js::slice_utf16(text, 20).unwrap_or_else(|| {
        give_up("words of an error that end in half a character");
        String::new()
    })
}

/// What is asked, or the answer to what cannot be.
fn asked<T: for<'t> Deserialize<'t>>(input: &str) -> Result<T, String> {
    from_text(input).map_err(|error| {
        let said = error.to_string();
        // Half of a character of two, which JavaScript's text may hold.
        if said.contains("surrogate") || said.contains("unexpected end of hex escape") {
            return json!({ "unported": "a text with half of a character" }).to_string();
        }
        json!({ "error": said }).to_string()
    })
}

/// What the tool `import_diagram` reads a text as: the reader of the format named or of what the
/// text is, in the order it asks, then `readDiagramText`.
fn read_text(format: &str, text: &str) -> Result<Read, Stop> {
    let named = || Err(Stop::Unported(format!("the format {format}")));
    if format == "xmi" {
        return named();
    }
    if format == "drawio" || sniff::is_drawio(text) {
        return drawio::read(text);
    }
    if format == "plantuml" || sniff::is_plantuml(text) {
        return plantuml::read(text);
    }
    if format == "excalidraw" || sniff::is_excalidraw(text) {
        return excalidraw::read(text);
    }
    if !matches!(format, "mermaid" | "d2" | "compose") {
        return named();
    }
    if pattern!(r"```[^\n]*")
        .replace_all(text, |_| String::new())
        .chars()
        .all(crate::js::is_space)
    {
        return Err(Stop::whole(
            "The text is empty: there is nothing to import.",
        ));
    }
    if sniff::is_sysml(text) {
        return Err(Stop::whole("This is SysML v2 text: import it as SysML v2."));
    }
    if format == "compose" {
        return Ok(Read::text(
            compose::read(text)?,
            Vec::new(),
            "Docker Compose",
        ));
    }
    if let Some((diagram, left)) = mermaid::read(format, text)? {
        return Ok(Read::text(diagram, left, "Mermaid"));
    }
    let (diagram, left) = d2::read(text)?;
    Ok(Read::text(diagram, left, "D2"))
}

/// A text read for the tool `import_diagram`.
pub(crate) struct ForTool {
    pub diagram: Value,
    /// Where XMI had the boxes on the diagram, and those inside others.
    pub places: Map<String, Value>,
    pub inside: Map<String, Value>,
    /// The words of the report, which the tool says of all but a Compose file.
    pub report: Option<String>,
}

/// Why a text was not read.
#[derive(Debug, PartialEq)]
pub(crate) enum NotRead {
    /// In the reference's words, with the line where they name one.
    Refused(String),
    Unported(String),
}

/// What the tool `import_diagram` reads, of any format; `interaction`: the open view is a sequence
/// diagram, which takes the interaction of a file of XMI.
pub(crate) fn read_for_tool(
    format: &str,
    text: &str,
    interaction: bool,
) -> Result<ForTool, NotRead> {
    begin();
    if format == "xmi" {
        return told(xmi::read(text, interaction)).map(xmi::Xmi::for_tool);
    }
    let read = told(read_text(format, text))?;
    Ok(ForTool {
        diagram: read.diagram,
        places: Map::new(),
        inside: Map::new(),
        report: (read.from != "Docker Compose").then_some(read.report),
    })
}

/// `readCompose` for the comparison with a box (`compose_drift.rs`): the services of a Docker Compose file.
fn compose_services(text: &str) -> Result<Vec<compose::Service>, NotRead> {
    begin();
    told(compose::services(text))
}

/// `{format, text}` → `{read: {diagram, from, left, report}}`, `{refused: words}` or `{unported:
/// why}`: a text read for an import, as the tool `import_diagram` reads it.
pub fn read_json(input: &str) -> String {
    #[derive(Deserialize)]
    struct Asked {
        format: String,
        text: String,
    }
    let asked: Asked = match asked(input) {
        Ok(asked) => asked,
        Err(answer) => return answer,
    };
    begin();
    let read = read_text(&asked.format, &asked.text);
    answered(read.map(|read| {
        let Read {
            diagram,
            left,
            from,
            report,
        } = read;
        json!({ "diagram": diagram, "from": from, "left": left, "report": report })
    }))
}

/// `{text, interaction}` → `{read: {diagram, places, inside?, report}, words}`, `{refused: words}` or
/// `{unported: why}`: XMI read for an import, with the words of its report; `interaction`: the
/// file's interaction, for an open sequence diagram.
pub fn xmi_json(input: &str) -> String {
    #[derive(Deserialize)]
    struct Asked {
        text: String,
        interaction: bool,
    }
    let asked: Asked = match asked(input) {
        Ok(asked) => asked,
        Err(answer) => return answer,
    };
    begin();
    let read = xmi::read(&asked.text, asked.interaction);
    answer(read.map(xmi::Xmi::answer))
}

/// An XML document → `{read: {ns, local, attributes, children, text, type?, id?, idref?}}`,
/// `{refused: words, line?}` or `{unported: why}`: what the readers of draw.io and XMI stand on, on
/// its own. The reference says the line of a mistake beside its words, not in them.
pub fn xml_json(text: &str) -> String {
    begin();
    match xml::parse(text) {
        Err(Stop::Refused {
            words,
            line: Some(line),
        }) if given_up().is_none() => json!({ "refused": words, "line": line }).to_string(),
        read => answered(read.map(|document| document.json())),
    }
}

/// A PNG as draw.io saves it → `{read: text}`, the file of draw.io's it carries, for `read_json` to
/// read; `{refused: words}` or `{unported: why}`.
pub fn drawio_of_png_json(bytes: &[u8]) -> String {
    begin();
    answered(drawio::drawio_of_png(bytes).map(Value::from))
}

/// What a reading ends in, as the text that is answered.
fn answered(read: Result<Value, Stop>) -> String {
    answer(read.map(|read| json!({ "read": read })))
}

/// The same, of a reading whose answer is made already.
fn answer(read: Result<Value, Stop>) -> String {
    match told(read) {
        Ok(answer) => answer,
        Err(NotRead::Refused(words)) => json!({ "refused": words }),
        Err(NotRead::Unported(why)) => json!({ "unported": why }),
    }
    .to_string()
}

/// What a reading ends in: one given up on the way says so, whatever it came to.
fn told<T>(read: Result<T, Stop>) -> Result<T, NotRead> {
    if let Some(why) = given_up() {
        return Err(NotRead::Unported(why));
    }
    read.map_err(|stop| match stop {
        Stop::Refused {
            words,
            line: Some(line),
        } => NotRead::Refused(format!("Line {line}: {words}")),
        Stop::Refused { words, line: None } => NotRead::Refused(words),
        Stop::Unported(why) => NotRead::Unported(why),
    })
}
