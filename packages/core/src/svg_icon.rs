//! SVG icons that people bring (#104), cleaned into the one narrow form `icons.rs` checks:
//! `sanitiseSvg` of `packages/model/src/diagram/svgIcon.ts`, with its lenient reader, and what is
//! built on it: a set in Iconify's JSON form (`readIconify`) and files named by their icons
//! (`readIconFiles` of apps/web lib/iconFiles.ts). Such a text is untrusted: what may run, load
//! from outside or is no part of the picture is left out, by an allow-list.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde_json::Value;

use crate::icons::{
    MAX_ICON_SVG, NS, fine_value, is_element, is_icon_attribute, is_icon_part, is_presentation,
};
use crate::js;
use crate::uml_data::js_object;

/// The most a file may be before it is cleaned, in UTF-16 units.
const MAX_ICON_FILE: usize = 1024 * 1024;
/// How deep elements may stand in each other. The reference goes on until its stack is full, which
/// is the engine's own number; the core stops long before its own is.
const DEEPEST: usize = 500;

const NO_SVG: &str = "This is no SVG.";
const ENTITIES_DECLARED: &str = "It declares entities of its own, which an icon must not.";
const NOTHING_LEFT: &str = "Nothing of it can be shown once it is cleaned.";
const NO_SIZE: &str = "It has no size: neither a viewBox nor a width and height.";
const TOO_LARGE: &str = "It is larger than 32 KB once cleaned.";
const FILE_TOO_LARGE: &str = "The file is larger than 1 MB: too large for an icon.";

/// Why there is no icon: the reference's words, or what the core cannot read as it does.
#[derive(Debug, PartialEq)]
pub(crate) enum Unclean {
    Refused(&'static str),
    Unported(&'static str),
}

use Unclean::{Refused, Unported};

struct Element {
    name: String,
    /// In the order they were first said; one said twice has its last value (`Map.set`).
    attributes: Vec<(String, String)>,
    children: Vec<Element>,
}

/// `Map.set`.
fn set(attributes: &mut Vec<(String, String)>, name: &str, value: String) {
    match attributes.iter_mut().find(|(known, _)| known == name) {
        Some(slot) => slot.1 = value,
        None => attributes.push((name.to_string(), value)),
    }
}

impl Element {
    fn attribute(&self, name: &str) -> Option<&str> {
        let mut said = self.attributes.iter();
        said.find(|(known, _)| known == name)
            .map(|(_, value)| value.as_str())
    }
}

/// `sanitiseSvg`: an SVG in the narrow form of an icon.
pub(crate) fn sanitise_svg(text: &str) -> Result<String, Unclean> {
    if js::length(text) > MAX_ICON_FILE {
        return Err(Refused(FILE_TOO_LARGE));
    }
    let root = Reader { text, at: 0 }.read()?;
    if root.name != "svg" {
        return Err(Refused(NO_SVG));
    }
    let view_box = size_of(&root).ok_or(Refused(NO_SIZE))?;
    let mut kept = cleaned(&root);
    let sizes = ["width", "height"];
    kept.attributes
        .retain(|(name, _)| !sizes.contains(&name.as_str()));
    set(&mut kept.attributes, "viewBox", view_box);
    if !draws(&kept) {
        return Err(Refused(NOTHING_LEFT));
    }
    let mut svg = String::new();
    write(&kept, true, &mut svg);
    if js::length(&svg) > MAX_ICON_SVG {
        return Err(Refused(TOO_LARGE));
    }
    Ok(svg)
}

/// `Number(text)` of a text without spaces: decimal, `Infinity`, or one of the bases with a prefix.
pub(crate) fn number(text: &str) -> Option<f64> {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    for (prefix, base) in [("0x", 16), ("0o", 8), ("0b", 2)] {
        let said = text.get(..2).filter(|p| p.eq_ignore_ascii_case(prefix));
        if said.is_some() {
            let rest = &text[2..];
            let value = rest.chars().try_fold(0.0, |sum: f64, c| {
                c.to_digit(base)
                    .map(|d| sum * f64::from(base) + f64::from(d))
            });
            return value.filter(|_| !rest.is_empty());
        }
    }
    let unsigned = text.strip_prefix(['+', '-']).unwrap_or(text);
    if unsigned == "Infinity" {
        return Some(f64::INFINITY);
    }
    let (mantissa, exponent) = match unsigned.split_once(['e', 'E']) {
        Some((mantissa, exponent)) => (mantissa, Some(exponent)),
        None => (unsigned, None),
    };
    let (whole, part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let plain =
        (digits(whole) && (part.is_empty() || digits(part))) || (whole.is_empty() && digits(part));
    let raised = exponent.is_none_or(|e| digits(e.strip_prefix(['+', '-']).unwrap_or(e)));
    if plain && raised {
        text.parse().ok()
    } else {
        None
    }
}

/// `sizeOf`: the viewBox of the root, its own when it is four numbers and a size, else one of its
/// width and height.
fn size_of(root: &Element) -> Option<String> {
    if let Some(said) = root.attribute("viewBox") {
        let parts = split_numbers(js::trim(said));
        let numbers: Vec<f64> = parts
            .iter()
            .filter_map(|part| number(part).filter(|n| n.is_finite()))
            .collect();
        if parts.len() == 4 && numbers.len() == 4 && numbers[2] > 0.0 && numbers[3] > 0.0 {
            return Some(parts.join(" "));
        }
    }
    let (width, height) = (length(root, "width")?, length(root, "height")?);
    Some(format!("0 0 {width} {height}"))
}

/// `text.split(/[\s,]+/)`: an empty piece where the text starts or ends with a comma.
fn split_numbers(text: &str) -> Vec<&str> {
    let between = |c: char| c == ',' || js::is_space(c);
    let mut parts = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(between) {
        parts.push(&rest[..at]);
        rest = rest[at..].trim_start_matches(between);
    }
    parts.push(rest);
    parts
}

/// A width or height in pixels, `/^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/`, as it is written.
fn length<'e>(root: &'e Element, name: &str) -> Option<&'e str> {
    let said = js::trim(root.attribute(name)?);
    let said = js::trim(said.strip_suffix("px").unwrap_or(said));
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let plain = match said.split_once('.') {
        Some((whole, part)) => digits(whole) && digits(part),
        None => digits(said),
    };
    let above_none = plain && said.parse::<f64>().is_ok_and(|n| n > 0.0);
    above_none.then_some(said)
}

/// `cleaned`: an element with only what an icon may have, its style as attributes.
fn cleaned(element: &Element) -> Element {
    let mut attributes = Vec::new();
    let mut keep = |name: &str, value: &str| {
        let tidy = js::collapse_spaces(value);
        let tidy = js::trim(&tidy);
        if is_icon_attribute(name) && fine_value(name, tidy) {
            set(&mut attributes, name, tidy.to_string());
        }
    };
    for (name, value) in &element.attributes {
        match name.as_str() {
            "style" => {}
            "xlink:href" => keep("href", value),
            name => keep(name, value),
        }
    }
    // A style says more than an attribute, as CSS has it.
    for declaration in element.attribute("style").unwrap_or("").split(';') {
        let Some((property, value)) = declaration.split_once(':') else {
            continue;
        };
        let property = js::lower(js::trim(property));
        if is_presentation(&property) {
            keep(&property, without_important(value));
        }
    }
    let children = element.children.iter();
    let children = children
        .filter(|child| child.name != "svg" && is_element(&child.name))
        .map(cleaned)
        // A `use` that points at nothing inside the icon draws nothing.
        .filter(|child| child.name != "use" || child.attribute("href").is_some())
        .collect();
    Element {
        name: element.name.clone(),
        attributes,
        children,
    }
}

/// `value.replace(/!important\s*$/i, '')`.
fn without_important(value: &str) -> &str {
    const IMPORTANT: &str = "!important";
    let end = value.trim_end_matches(js::is_space);
    let at = end.len().saturating_sub(IMPORTANT.len());
    match end.get(at..) {
        Some(tail) if tail.eq_ignore_ascii_case(IMPORTANT) => &end[..at],
        _ => value,
    }
}

/// `draws`: whether an element draws something, a shape that is not only defined for others.
fn draws(element: &Element) -> bool {
    element.children.iter().any(|child| {
        let name = child.name.as_str();
        !matches!(
            name,
            "defs" | "clipPath" | "mask" | "symbol" | "linearGradient" | "radialGradient"
        ) && (matches!(
            name,
            "path" | "circle" | "ellipse" | "line" | "polyline" | "polygon" | "rect" | "use"
        ) || draws(child))
    })
}

/// `written`.
fn write(element: &Element, root: bool, out: &mut String) {
    out.push('<');
    out.push_str(&element.name);
    let mut said = |name: &str, value: &str| {
        out.extend([" ", name, "=\"", value, "\""]);
    };
    if root {
        said("xmlns", NS);
    }
    let mut attributes: Vec<_> = element.attributes.iter().collect();
    // Names of the allow-list: ASCII, so bytes are in the order of UTF-16 units.
    attributes.sort_by_key(|(name, _)| name);
    for (name, value) in attributes {
        said(name, value);
    }
    if element.children.is_empty() {
        out.push_str("/>");
        return;
    }
    out.push('>');
    for child in &element.children {
        write(child, false, out);
    }
    out.extend(["</", element.name.as_str(), ">"]);
}

/// `decoded`: a value with XML's entities read; one XML does not know stays as it is written.
fn decoded(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let said = rest[1..]
            .split_once(';')
            .and_then(|(name, after)| entity(name).map(|read| (read, after)));
        match said {
            Some((read, after)) => {
                out.push_str(&read);
                rest = after;
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// What stands for `&name;`, `/#x[0-9a-fA-F]+|#\d+|[A-Za-z]+/`; none for what stays as written.
fn entity(name: &str) -> Option<String> {
    let code = |digits: &str, base: u32| {
        if digits.is_empty() || !digits.chars().all(|c| c.is_digit(base)) {
            return None;
        }
        // One past what a `u32` holds is past every character as well.
        let code = u32::from_str_radix(digits, base).ok()?;
        // Half a surrogate pair alone, which no text of the core holds: neither is a plain value.
        let read = |code| char::from_u32(code).unwrap_or(char::REPLACEMENT_CHARACTER);
        (code > 0 && code <= 0x10_FFFF).then(|| read(code).to_string())
    };
    if let Some(digits) = name.strip_prefix("#x") {
        return code(digits, 16);
    }
    if let Some(digits) = name.strip_prefix('#') {
        return code(digits, 10);
    }
    let read = match name {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        _ => return None,
    };
    Some(read.to_string())
}

/// `parse`: the first element of an XML text with all inside it, read leniently.
struct Reader<'t> {
    text: &'t str,
    /// Where it is, in bytes, always between two characters.
    at: usize,
}

impl<'t> Reader<'t> {
    fn rest(&self) -> &'t str {
        &self.text[self.at..]
    }

    fn done(&self) -> bool {
        self.at >= self.text.len()
    }

    /// Past the next `end`; to the end of the text where there is none.
    fn skip_to(&mut self, end: &str) {
        self.at = match self.rest().find(end) {
            Some(found) => self.at + found + end.len(),
            None => self.text.len(),
        };
    }

    fn skip_spaces(&mut self) {
        self.at = self.text.len() - self.rest().trim_start_matches(js::is_space).len();
    }

    /// As many characters as `fits` takes, passed over.
    fn take(&mut self, fits: impl Fn(char) -> bool) -> &'t str {
        let rest = self.rest();
        let end = rest.find(|c| !fits(c)).unwrap_or(rest.len());
        self.at += end;
        &rest[..end]
    }

    /// `/[A-Za-z_][\w:.-]*/`, passed over; nothing passed where there is none.
    fn name(&mut self) -> Option<&'t str> {
        let starts = |c: char| c.is_ascii_alphabetic() || c == '_';
        if !self.rest().starts_with(starts) {
            return None;
        }
        Some(self.take(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | ':' | '.' | '-')))
    }

    fn read(mut self) -> Result<Element, Unclean> {
        // The elements open now, each with what is read of it, the root first.
        let mut open: Vec<Element> = Vec::new();
        let mut root = None;
        while root.is_none() {
            let Some(found) = self.rest().find('<') else {
                break;
            };
            self.at += found;
            let rest = self.rest();
            if rest.starts_with("<?") {
                self.skip_to("?>");
            } else if rest.starts_with("<!--") {
                self.skip_to("-->");
            } else if rest.starts_with("<![CDATA[") {
                self.skip_to("]]>");
            } else if rest.starts_with("<!") {
                let declaration = rest.find('>').map_or(rest, |close| &rest[..close]);
                if declaration.contains('[') || declares_entities(self.text) {
                    return Err(Refused(ENTITIES_DECLARED));
                }
                self.skip_to(">");
            } else if rest.starts_with("</") {
                self.at += 2;
                let name = self.name();
                self.skip_to(">");
                let closes = name.and_then(|name| open.iter().rposition(|one| one.name == name));
                if let Some(at) = closes {
                    root = close(&mut open, at);
                }
            } else {
                self.at += 1;
                let (element, closed) = self.element()?;
                if open.len() >= DEEPEST {
                    return Err(Unported(
                        "a picture whose elements stand more than 500 deep in each other",
                    ));
                }
                open.push(element);
                if closed {
                    let last = open.len() - 1;
                    root = close(&mut open, last);
                }
            }
        }
        // A text that ends early: what is open closes there.
        root.or_else(|| close(&mut open, 0)).ok_or(Refused(NO_SVG))
    }

    /// An element from its name on, its attributes read, and whether it closes itself.
    fn element(&mut self) -> Result<(Element, bool), Unclean> {
        let name = self.name().ok_or(Refused(NO_SVG))?;
        let mut element = Element {
            name: name.to_string(),
            attributes: Vec::new(),
            children: Vec::new(),
        };
        loop {
            self.skip_spaces();
            if self.done() {
                return Err(Refused(NO_SVG));
            }
            if self.rest().starts_with("/>") {
                self.at += 2;
                return Ok((element, true));
            }
            if self.rest().starts_with('>') {
                self.at += 1;
                return Ok((element, false));
            }
            let name = self.take(|c| !js::is_space(c) && !matches!(c, '=' | '/' | '>'));
            if name.is_empty() {
                return Err(Refused(NO_SVG));
            }
            self.skip_spaces();
            let mut value = "";
            if self.rest().starts_with('=') {
                self.at += 1;
                self.skip_spaces();
                let quote = self
                    .rest()
                    .chars()
                    .next()
                    .filter(|c| matches!(c, '"' | '\''));
                if let Some(quote) = quote {
                    let said = &self.rest()[1..];
                    let end = said.find(quote).ok_or(Refused(NO_SVG))?;
                    value = &said[..end];
                    self.at += end + 2;
                } else {
                    value = self.take(|c| !js::is_space(c) && c != '>');
                }
            }
            set(&mut element.attributes, name, decoded(value));
        }
    }
}

/// `/<!ENTITY/i`.
fn declares_entities(text: &str) -> bool {
    let entity = b"<!entity";
    let mut windows = text.as_bytes().windows(entity.len());
    windows.any(|seen| seen.eq_ignore_ascii_case(entity))
}

/// The open elements from the one at `at` on closed, each into the one it stands in; the root when
/// it was the last.
fn close(open: &mut Vec<Element>, at: usize) -> Option<Element> {
    while open.len() > at {
        let element = open.pop()?;
        match open.last_mut() {
            Some(around) => around.children.push(element),
            None => return Some(element),
        }
    }
    None
}

/// What came of the files or of a set: the icons by name, in the order of a JavaScript object, and
/// what was left out and why. A set says its own details.
#[derive(Default)]
pub(crate) struct ReadIcons {
    pub icons: serde_json::Map<String, Value>,
    pub skipped: Vec<(String, String)>,
    pub details: Option<IconSetInfo>,
}

/// What a set says of itself (`IconSetInfo`).
pub(crate) struct IconSetInfo {
    pub prefix: String,
    pub name: String,
    pub licence: String,
    pub author: Option<String>,
}

/// Why nothing was read, in the reference's words, or what the core cannot read as it does.
pub(crate) enum Unread {
    Refused(String),
    Unported(&'static str),
}

/// `readIconFiles`: SVG files, one icon each, named by the file, or one set in Iconify's JSON form.
/// Neither of two files that make one name is taken; what is left out stands in the files' order.
pub(crate) fn read_icon_files(files: &[(&str, &str)]) -> Result<ReadIcons, Unread> {
    let is_set = |name: &str| ends_with(name, ".json");
    match files {
        [(name, set)] if is_set(name) => return read_iconify(set, name),
        _ if files.is_empty() || files.iter().any(|(name, _)| is_set(name)) => {
            return Err(Unread::Refused(
                "Choose SVG files, or one Iconify set alone.".into(),
            ));
        }
        _ => {}
    }
    let mut named: IndexMap<String, Vec<(&str, &str)>> = IndexMap::new();
    let mut skipped = Vec::new();
    for (file, svg) in files {
        match icon_name_of_file(file) {
            Some(name) => named.entry(name).or_default().push((file, svg)),
            None => skipped.push((
                file.to_string(),
                "Its name has no letters or digits to name an icon by.".to_string(),
            )),
        }
    }
    let mut icons = Vec::new();
    for (name, same) in named {
        if let [(file, svg)] = same[..] {
            match sanitise_svg(svg) {
                Ok(svg) => icons.push((name, Value::String(svg))),
                Err(Refused(why)) => skipped.push((file.to_string(), why.to_string())),
                Err(Unported(why)) => return Err(Unread::Unported(why)),
            }
            continue;
        }
        for (file, _) in same {
            let why = format!("Another file makes the same name, {name}.");
            skipped.push((file.to_string(), why));
        }
    }
    // Files of one name stand where the last of them does.
    let order: HashMap<&str, usize> = (files.iter().enumerate())
        .map(|(at, (file, _))| (*file, at))
        .collect();
    js::sort_by(&mut skipped, |(a, _), (b, _)| {
        order.get(a.as_str()).cmp(&order.get(b.as_str()))
    });
    Ok(ReadIcons {
        icons: js_object(icons),
        skipped,
        details: None,
    })
}

/// Whether a file's name ends so, whatever its case.
fn ends_with(name: &str, ending: &str) -> bool {
    let from = name.len().checked_sub(ending.len());
    from.and_then(|at| name.get(at..))
        .is_some_and(|end| end.eq_ignore_ascii_case(ending))
}

/// `iconNameOfFile`: an icon's name made of a file's, none where that has no letter or digit.
fn icon_name_of_file(file: &str) -> Option<String> {
    let base = file.rsplit(['/', '\\']).next().unwrap_or("");
    let base = if ends_with(base, ".svg") {
        &base[..base.len() - 4]
    } else {
        base
    };
    slug(base)
}

/// `iconPrefixOf`: a prefix for a set of this name.
#[cfg(feature = "full")]
pub(crate) fn icon_prefix_of(name: &str) -> Option<String> {
    // Of ASCII alone.
    slug(name).map(|made| made[..made.len().min(40)].trim_end_matches('-').to_string())
}

/// `slug`: lower case, a hyphen for each run of anything but letters and digits, none at the ends.
fn slug(text: &str) -> Option<String> {
    let lower = js::lower(text);
    let parts: Vec<&str> = (lower.split(|c: char| !matches!(c, 'a'..='z' | '0'..='9')))
        .filter(|part| !part.is_empty())
        .collect();
    (!parts.is_empty()).then(|| parts.join("-"))
}

/// `text`: a text trimmed, nothing for what is none.
fn text(value: Option<&Value>) -> &str {
    value.and_then(Value::as_str).map_or("", js::trim)
}

/// Whether a value counts as true to JavaScript.
fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(said)) => *said,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(said)) => !said.is_empty(),
        Some(Value::Array(_) | Value::Object(_)) => true,
    }
}

/// `readIconFiles` of a set in Iconify's JSON form, the text of this file.
pub(crate) fn read_iconify(input: &str, file: &str) -> Result<ReadIcons, Unread> {
    let json: Value = match serde_json::from_str(input) {
        Ok(json) => json,
        Err(error) => {
            let said = error.to_string();
            // serde_json's words for what JavaScript reads (workspace_file.rs), and for lists in
            // lists past its own depth.
            let unread = [
                "number out of range",
                "lone leading surrogate",
                "unexpected end of hex escape",
                "recursion limit exceeded",
            ];
            if unread.iter().any(|words| said.contains(words)) {
                return Err(Unread::Unported(
                    "a set of icons that says a number or a text the core cannot read as JavaScript does",
                ));
            }
            Value::Null
        }
    };
    let refused = |words: String| Err(Unread::Refused(format!("{file}: {words}")));
    let (Some(prefix), Some(icons)) = (
        json.get("prefix").and_then(Value::as_str),
        json.get("icons").and_then(Value::as_object),
    ) else {
        return refused("This is no Iconify set: it has no prefix and no icons.".into());
    };
    if !is_icon_part(prefix) {
        return refused(format!(
            "Its prefix \"{prefix}\" is not lower-case letters, digits and hyphens."
        ));
    }
    let said = |part: &str, key: &str| {
        let part = json.get("info").and_then(|info| info.get(part));
        text(part.and_then(|part| part.get(key))).to_string()
    };
    let name = text(json.get("info").and_then(|info| info.get("name")));
    let or = |first: String, second: String| if first.is_empty() { second } else { first };
    let details = IconSetInfo {
        prefix: prefix.to_string(),
        name: or(name.to_string(), prefix.to_string()),
        licence: or(said("license", "spdx"), said("license", "title")),
        author: Some(said("author", "name")).filter(|author| !author.is_empty()),
    };
    let mut cleaned = Vec::new();
    let mut skipped = Vec::new();
    for (name, icon) in js_object(icons.clone()) {
        match iconify_icon(&json, &name, &icon) {
            Ok(svg) => cleaned.push((name, Value::String(svg))),
            Err(Refused(why)) => skipped.push((name, why.to_string())),
            Err(Unported(why)) => return Err(Unread::Unported(why)),
        }
    }
    Ok(ReadIcons {
        icons: js_object(cleaned),
        skipped,
        details: Some(details),
    })
}

/// An icon of a set as an SVG of its own, cleaned.
fn iconify_icon(json: &Value, name: &str, icon: &Value) -> Result<String, Unclean> {
    if !is_icon_part(name) {
        return Err(Refused(
            "Its name is not lower-case letters, digits and hyphens.",
        ));
    }
    let Some(body) = icon.get("body").and_then(Value::as_str) else {
        return Err(Refused("It has no picture."));
    };
    let turned = ["rotate", "hFlip", "vFlip"];
    if turned.iter().any(|key| truthy(icon.get(key))) {
        return Err(Refused(
            "It is turned or mirrored, which the import does not take.",
        ));
    }
    let size = |key: &str, usual: f64| {
        let said = |of: &Value| of.get(key).and_then(Value::as_f64);
        js::number_string(said(icon).or_else(|| said(json)).unwrap_or(usual))
    };
    let size = [
        size("left", 0.0),
        size("top", 0.0),
        size("width", 16.0),
        size("height", 16.0),
    ];
    let view_box = size.join(" ");
    sanitise_svg(&format!(
        "<svg xmlns=\"{NS}\" viewBox=\"{view_box}\">{body}</svg>"
    ))
}
