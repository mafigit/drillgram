//! The diagram as an SVG file of its own (#113), written as apps/web export/svg.ts writes a
//! display list (`svgOf`), with the faces of the client's fonts its texts use (export/fonts.ts
//! `facesUsed`) and the client's pictures of the icons. `export_diagram` as SVG answers with it.

use std::collections::HashSet;

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::client::FromClient;
use super::close_up::Part;
use super::{Answered, Face, Fault, Session, refused};
use crate::display::part::{area_of, part_of, whole_of};
use crate::display::{
    Arrowhead, DisplayList, Drawing, Item, Paint, display_area_of, display_list_of,
};
use crate::text::{Measure, Role};

/// `COLOURS` of export/palette.ts: the light theme's colours as hex (oklch clipped to sRGB),
/// written as the reference computes them; the SVG's byte equality with the reference in
/// session.spec.ts checks those a drawing uses.
pub const COLOURS: &[(&str, &str)] = &[
    ("canvas", "#fafafa"),
    ("foreground", "#0a0a0a"),
    ("card", "#ffffff"),
    ("card-foreground", "#0a0a0a"),
    ("popover", "#ffffff"),
    ("muted", "#f5f5f5"),
    ("external", "#f5f5f5"),
    ("muted-foreground", "#6c6c6c"),
    ("border", "#e5e5e5"),
    ("destructive", "#e7000b"),
    ("kind-box", "#737373"),
    ("kind-person", "#008fe1"),
    ("kind-softwareSystem", "#5358ee"),
    ("kind-container", "#00978a"),
    ("kind-component", "#de7c00"),
    ("kind-code", "#6b727e"),
    ("kind-infrastructureNode", "#2a904b"),
    ("kind-deploymentNode", "#9d6044"),
    ("note", "#fee685"),
    ("note-ink", "#292524"),
    ("note-pin", "#e7000b"),
];

/// `LINE_COLOUR_HEX` of the model.
const LINE_COLOURS: &[(&str, &str)] = &[
    ("red", "#dc2626"),
    ("orange", "#ea580c"),
    ("yellow", "#ca8a04"),
    ("green", "#16a34a"),
    ("teal", "#0d9488"),
    ("blue", "#2563eb"),
    ("purple", "#9333ea"),
    ("pink", "#db2777"),
];

/// `FILL_COLOUR_HEX` of the model.
const FILL_COLOURS: &[(&str, &str)] = &[
    ("yellow", "#fee685"),
    ("orange", "#fed7aa"),
    ("red", "#fecaca"),
    ("pink", "#fbcfe8"),
    ("purple", "#e9d5ff"),
    ("blue", "#bfdbfe"),
    ("teal", "#99f6e4"),
    ("green", "#bbf7d0"),
    ("grey", "#e5e7eb"),
];

/// `MONO` and `SANS` of scene/text.ts: the families a text is drawn in.
const SANS: &str = "'Geist Static', ui-sans-serif, system-ui, sans-serif";
const MONO: &str = "'Geist Mono Static', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";

/// Lucide's icons (ISC licence) for the kinds, drawn on a 24 px grid (`KIND_SHAPES`).
const KIND_SHAPES: &[(&str, &str)] = &[
    (
        "box",
        r#"<rect width="18" height="18" x="3" y="3" rx="2"/>"#,
    ),
    (
        "person",
        r#"<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>"#,
    ),
    (
        "softwareSystem",
        r#"<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>"#,
    ),
    (
        "container",
        r#"<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>"#,
    ),
    (
        "component",
        r#"<path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z"/><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z"/><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/>"#,
    ),
    (
        "code",
        r#"<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>"#,
    ),
    (
        "infrastructureNode",
        r#"<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>"#,
    ),
    (
        "deploymentNode",
        r#"<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>"#,
    ),
];

fn unported(what: impl Into<String>) -> Fault {
    Fault::Unported(what.into())
}

fn listed(table: &[(&str, &'static str)], key: &str) -> Option<&'static str> {
    table
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, value)| *value)
}

/// `escapeXml`: text made safe for XML.
pub fn escape_xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

/// `n`: a number as short as SVG needs it, `String(Math.round(value * 100) / 100)`.
pub(super) fn n(value: f64) -> String {
    crate::js::number_string(crate::js::round(value * 100.0) / 100.0)
}

/// `share`: an opacity to a thousandth, as the web writes it: a hundredth is two or three of the 255
/// shades, and grounds and shadows lie over each other.
fn share(value: f64) -> String {
    crate::js::number_string(crate::js::round(value * 1000.0) / 1000.0)
}

/// `colourOf`: a colour of the display list in the light theme.
fn colour_of(paint: &Paint) -> Result<String, Fault> {
    let found = match paint {
        Paint::None => Some("none"),
        Paint::Token(token) => listed(COLOURS, token),
        Paint::Line(line) => listed(LINE_COLOURS, line),
        Paint::Fill(fill) => listed(FILL_COLOURS, fill),
        Paint::Colour(colour) => return Ok(colour.clone()),
    };
    // The reference writes `undefined` for a colour it has no hex of.
    Ok(found.unwrap_or("undefined").to_string())
}

/// `markerId`: the id of an arrowhead's marker.
fn marker_id(end: &Arrowhead) -> String {
    if end.head == "open" {
        return "arrow-to-frame".into();
    }
    match &end.paint {
        Paint::Line(line) => format!("arrow-{line}"),
        _ => "arrow".into(),
    }
}

/// `marker`: Vue Flow's closed arrow, or an open one of two strokes, by the id its lines name it by.
pub(super) fn marker(end: &Arrowhead, id: &str) -> Result<String, Fault> {
    let colour = colour_of(&end.paint)?;
    let closed = end.head == "closed";
    let fill = if closed { colour.as_str() } else { "none" };
    let points = if closed {
        "-5,-4 0,0 -5,4 -5,-4"
    } else {
        "-5,-4 0,0 -5,4"
    };
    Ok(format!(
        r#"<marker id="{id}" viewBox="-10 -10 20 20" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0"><polyline points="{points}" fill="{fill}" stroke="{colour}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/></marker>"#
    ))
}

/// `lookOf`: an item's look as SVG's attributes.
fn look_of(item: &Item) -> Result<String, Fault> {
    let mut look = String::new();
    if let Some(fill) = &item.fill {
        look += &format!(r#" fill="{}""#, colour_of(fill)?);
    }
    if let Some(v) = item.fill_opacity {
        look += &format!(r#" fill-opacity="{}""#, share(v));
    }
    if let Some(stroke) = &item.stroke {
        look += &format!(r#" stroke="{}""#, colour_of(stroke)?);
    }
    if let Some(v) = item.stroke_opacity {
        look += &format!(r#" stroke-opacity="{}""#, share(v));
    }
    if let Some(v) = item.stroke_width {
        look += &format!(r#" stroke-width="{}""#, n(v));
    }
    if let Some(dash) = &item.dash {
        look += &format!(r#" stroke-dasharray="{dash}""#);
    }
    if let Some(cap) = item.cap {
        look += &format!(r#" stroke-linecap="{cap}""#);
    }
    if let Some(join) = item.join {
        look += &format!(r#" stroke-linejoin="{join}""#);
    }
    if let Some(v) = item.opacity {
        look += &format!(r#" opacity="{}""#, share(v));
    }
    Ok(look)
}

/// `dataOf`: what an item is, as `data-` attributes.
fn data_of(item: &Item) -> String {
    item.data
        .iter()
        .flatten()
        .map(|(name, value)| format!(r#" data-{name}="{}""#, escape_xml(value)))
        .collect()
}

/// `moved`: a translation, and a scale.
fn moved(item: &Item) -> String {
    if item.at.is_none() && item.scale.is_none() {
        return String::new();
    }
    let (x, y) = item.at.map_or((0.0, 0.0), |at| (at.x, at.y));
    let scale = item
        .scale
        .map_or(String::new(), |s| format!(" scale({})", n(s)));
    format!(r#" transform="translate({} {}){scale}""#, n(x), n(y))
}

fn number(value: Option<f64>, what: &str) -> Result<String, Fault> {
    value
        .map(n)
        .ok_or_else(|| unported(format!("an item without {what}")))
}

/// `itemSvg`: one item of a display list, and what it holds, as SVG.
pub(super) fn item_svg(
    item: &Item,
    icons: &indexmap::IndexMap<String, String>,
) -> Result<String, Fault> {
    let look = look_of(item)?;
    let data = data_of(item);
    Ok(match item.kind {
        "rect" => format!(
            r#"<rect{data} x="{}" y="{}" width="{}" height="{}"{}{look}/>"#,
            number(item.x, "x")?,
            number(item.y, "y")?,
            number(item.width, "a width")?,
            number(item.height, "a height")?,
            item.r
                .map_or(String::new(), |r| format!(r#" rx="{}""#, n(r))),
        ),
        "circle" => format!(
            r#"<circle{data} cx="{}" cy="{}" r="{}"{look}/>"#,
            number(item.cx, "cx")?,
            number(item.cy, "cy")?,
            number(item.r, "r")?,
        ),
        "line" => format!(
            r#"<line{data} x1="{}" y1="{}" x2="{}" y2="{}"{look}/>"#,
            number(item.x1, "x1")?,
            number(item.y1, "y1")?,
            number(item.x2, "x2")?,
            number(item.y2, "y2")?,
        ),
        "path" => format!(
            r#"<path{data} d="{}"{}{look}{}/>"#,
            item.d.as_deref().unwrap_or("undefined"),
            moved(&Item {
                scale: None,
                ..item.clone()
            }),
            item.end.as_ref().map_or(String::new(), |end| format!(
                r#" marker-end="url(#{})""#,
                marker_id(end)
            )),
        ),
        "text" => {
            let Some(font) = &item.font else {
                return Err(unported("a text without a font"));
            };
            let family = match font.family {
                None => String::new(),
                Some(family) => {
                    format!(
                        r#" font-family="{}""#,
                        escape_xml(if family == "mono" { MONO } else { SANS })
                    )
                }
            };
            let weight = font.weight.map_or(String::new(), |w| {
                format!(r#" font-weight="{}""#, crate::js::number_string(w))
            });
            let mut said = format!(
                r#"<text{data} x="{}" y="{}"{family} font-size="{}"{weight}{look}"#,
                number(item.x, "x")?,
                number(item.y, "y")?,
                n(font.size),
            );
            if let Some(anchor) = item.anchor {
                said += &format!(r#" text-anchor="{anchor}""#);
            }
            let flags = [
                (item.middle, r#" dominant-baseline="central""#),
                (item.italic, r#" font-style="italic""#),
                (item.underline, r#" text-decoration="underline""#),
            ];
            for (on, attribute) in flags {
                if on == Some(true) {
                    said += attribute;
                }
            }
            if let Some(spacing) = item.letter_spacing {
                said += &format!(r#" letter-spacing="{}""#, n(spacing));
            }
            if item.keep_spaces == Some(true) {
                said += r#" xml:space="preserve""#;
            }
            if item.stroke_under == Some(true) {
                said += r#" paint-order="stroke""#;
            }
            said += &format!(
                ">{}</text>",
                escape_xml(item.text.as_deref().unwrap_or_default())
            );
            said
        }
        "image" => format!(
            r#"<image{data} x="{}" y="{}" width="{}" height="{}" preserveAspectRatio="xMidYMid meet" href="{}"/>"#,
            number(item.x, "x")?,
            number(item.y, "y")?,
            number(item.width, "a width")?,
            number(item.height, "a height")?,
            escape_xml(
                item.icon
                    .as_ref()
                    .and_then(|icon| icons.get(icon))
                    .map_or("", String::as_str)
            ),
        ),
        "shape" => {
            let name = item.name.as_deref().unwrap_or_default();
            let shape = name
                .strip_prefix("kind:")
                .and_then(|kind| listed(KIND_SHAPES, kind))
                .ok_or_else(|| unported(format!("No picture {name}")))?;
            format!("<g{data}{}{look}>{shape}</g>", moved(item))
        }
        "group" => {
            let title = item.title.as_ref().map_or(String::new(), |t| {
                format!("<title>{}</title>", escape_xml(t))
            });
            let mut inner = String::new();
            for one in item.items.iter().flatten() {
                inner += &item_svg(one, icons)?;
            }
            format!("<g{data}{}{look}>{title}{inner}</g>", moved(item))
        }
        other => return Err(unported(format!("an item of the kind {other}"))),
    })
}

/// `svgOf`: a display list as a standalone SVG document.
pub fn svg_of(
    list: &DisplayList,
    faces: &[&Face],
    icons: &indexmap::IndexMap<String, String>,
) -> Result<String, Fault> {
    let font: String = faces
        .iter()
        .map(|face| {
            format!(
                "@font-face{{font-family:'{}';font-style:normal;font-weight:{};src:url({}) format('woff2');unicode-range:{}}}",
                face.name,
                crate::js::number_string(face.weight),
                face.url,
                face.range
            )
        })
        .collect();
    let font = if font.is_empty() {
        font
    } else {
        format!("<style>{font}</style>")
    };
    let mut markers = String::new();
    for end in &list.arrowheads {
        markers += &marker(end, &marker_id(end))?;
    }
    let (width, height) = (
        crate::js::number_string(list.width),
        crate::js::number_string(list.height),
    );
    let mut lines = vec![
        format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" text-rendering="geometricPrecision">"#
        ),
        format!("<title>{}</title>", escape_xml(&list.title)),
        if list.credits.is_empty() {
            String::new()
        } else {
            let credits: Vec<String> = list.credits.iter().map(|c| escape_xml(c)).collect();
            format!("<metadata>{}</metadata>", credits.join("\n"))
        },
        format!("<defs>{font}{markers}</defs>"),
    ];
    for item in &list.items {
        lines.push(item_svg(item, icons)?);
    }
    lines.push("</svg>".into());
    Ok(lines.join("\n"))
}

/// A face's `unicode-range` as [first, last] code points, as `parseFaces` reads it (`parseInt`
/// of base 16: the hex digits it starts with; none is no number, which holds nothing).
fn ranges(range: &str) -> Vec<(f64, f64)> {
    let hex = |text: &str| -> f64 {
        let text = crate::js::trim(text);
        let digits: String = text.chars().take_while(char::is_ascii_hexdigit).collect();
        u64::from_str_radix(&digits, 16).map_or(f64::NAN, |v| v as f64)
    };
    range
        .split(',')
        .map(|part| {
            let part = crate::js::trim(part);
            let part = part
                .strip_prefix("U+")
                .or_else(|| part.strip_prefix("u+"))
                .unwrap_or(part);
            let mut ends = part.split('-');
            let first = ends.next().unwrap_or_default();
            let last = ends.next().unwrap_or(first);
            (hex(first), hex(last))
        })
        .collect()
}

/// `nearestWeight`: the weight a browser takes for a wanted one among those a family has.
fn nearest_weight(wanted: f64, weights: &[f64]) -> f64 {
    if weights.contains(&wanted) {
        return wanted;
    }
    let mut up: Vec<f64> = weights.iter().copied().filter(|w| *w > wanted).collect();
    crate::js::sort_by(&mut up, f64::total_cmp);
    let mut down: Vec<f64> = weights.iter().copied().filter(|w| *w < wanted).collect();
    crate::js::sort_by(&mut down, |a, b| b.total_cmp(a));
    let first = |list: &[f64]| list.first().copied();
    let found = if (400.0..=500.0).contains(&wanted) {
        let to_five_hundred: Vec<f64> = up.iter().copied().filter(|w| *w <= 500.0).collect();
        first(&to_five_hundred).or(first(&down)).or(first(&up))
    } else if wanted < 400.0 {
        first(&down).or(first(&up))
    } else {
        first(&up).or(first(&down))
    };
    found.unwrap_or(f64::NAN)
}

fn texts_of<'l>(items: &'l [Item], out: &mut Vec<&'l Item>) {
    for item in items {
        if item.kind == "text" {
            out.push(item);
        } else if item.kind == "group" {
            texts_of(item.items.as_deref().unwrap_or_default(), out);
        }
    }
}

/// `facesUsed`: the faces a drawing's texts are drawn with, in the order the client gave them.
fn faces_used<'f>(list: &DisplayList, faces: &'f [Face]) -> Vec<&'f Face> {
    let parsed: Vec<Vec<(f64, f64)>> = faces.iter().map(|f| ranges(&f.range)).collect();
    let mut used = vec![false; faces.len()];
    let mut texts = Vec::new();
    texts_of(&list.items, &mut texts);
    for text in texts {
        let Some(family) = text.font.as_ref().and_then(|f| f.family) else {
            continue;
        };
        let own: Vec<usize> = (0..faces.len())
            .filter(|&at| faces[at].family == family)
            .collect();
        if own.is_empty() {
            continue;
        }
        let mut weights: Vec<f64> = Vec::new();
        for &at in &own {
            if !weights.contains(&faces[at].weight) {
                weights.push(faces[at].weight);
            }
        }
        let weight = nearest_weight(
            text.font.as_ref().and_then(|f| f.weight).unwrap_or(400.0),
            &weights,
        );
        for character in text.text.as_deref().unwrap_or_default().chars() {
            let point = f64::from(u32::from(character));
            for &at in &own {
                if faces[at].weight == weight
                    && parsed[at]
                        .iter()
                        .any(|(first, last)| point >= *first && point <= *last)
                {
                    used[at] = true;
                }
            }
        }
    }
    faces
        .iter()
        .zip(used)
        .filter(|(_, on)| *on)
        .map(|(face, _)| face)
        .collect()
}

/// `fileName`: a file name from a diagram's title, "Online Shop" giving "online-shop.svg": its
/// letters decomposed as NFKD does (`unicode-normalization`), the marks U+0300 to U+036F taken
/// off, lower case, every run of anything but a to z and 0 to 9 one dash, none at either end.
pub fn file_name(title: &str, extension: &str) -> Result<String, Fault> {
    use unicode_normalization::UnicodeNormalization;
    let plain: String = title
        .nfkd()
        .filter(|c| !('\u{0300}'..='\u{036F}').contains(c))
        .collect();
    let mut slug = String::new();
    for c in crate::js::lower(&plain).chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.ends_with('-') || slug.is_empty() {
            slug.push('-');
        }
    }
    let slug = slug.strip_prefix('-').unwrap_or(&slug);
    let slug = slug.strip_suffix('-').unwrap_or(slug);
    Ok(format!(
        "{}.{extension}",
        if slug.is_empty() { "diagram" } else { slug }
    ))
}

/// The most the pictures of a drawing may take together where nobody but a server makes it, in bytes:
/// each is in the file once for every card that shows it.
const MAX_PICTURES: usize = 16_000_000;

fn weight_of(items: &[Item], pictures: &IndexMap<String, String>) -> usize {
    let of = |item: &Item| {
        let own = item.icon.as_ref().and_then(|icon| pictures.get(icon));
        own.map_or(0, String::len) + weight_of(item.items.as_deref().unwrap_or_default(), pictures)
    };
    items.iter().map(of).sum()
}

/// The pictures of the icons on a scene (`iconPictures` of export/download.ts), where no client gave them
/// before: the workspace's own are in it, the app's are asked for. One that nobody has is left out.
#[cfg(feature = "full")]
fn pictures_of(
    scene: &crate::scene::Scene,
    client: &FromClient,
) -> Result<IndexMap<String, String>, Fault> {
    let on_cards = scene.cards.iter().flat_map(|card| &card.data.icons);
    let on_frames = scene.groups.iter().filter_map(|group| {
        let style = group.style.as_ref()?;
        style.get("icon")?.as_str()
    });
    let names: indexmap::IndexSet<&str> = on_cards.map(String::as_str).chain(on_frames).collect();
    let the_apps: Vec<&str> = names.iter().copied().filter(|n| !n.contains(':')).collect();
    let given = match the_apps.as_slice() {
        [] => None,
        some => Some(client.icon_urls(some)?),
    };
    let url = |name: &str| {
        if !name.contains(':') {
            return given?.get(name).cloned();
        }
        let own = scene.custom_icons.as_ref()?.get(name)?;
        let picture = crate::export::words::base64(own.svg.as_bytes());
        Some(format!("data:image/svg+xml;base64,{picture}"))
    };
    Ok(names
        .iter()
        .filter_map(|name| Some(((*name).to_string(), url(name)?)))
        .collect())
}

/// The canvas build runs in no server.
#[cfg(not(feature = "full"))]
fn pictures_of(_: &crate::scene::Scene, _: &FromClient) -> Result<IndexMap<String, String>, Fault> {
    Ok(IndexMap::new())
}

/// `export_diagram` as SVG: the open view's scene drawn as the export draws it, or the part of it that is asked for, with the faces of
/// the client's fonts its texts use and the client's pictures of the icons. A server's session asks for
/// the pictures of the app's it shows (`iconUrls`).
pub(crate) fn export_svg(
    session: &mut Session,
    measure: &Measure,
    client: &FromClient,
    part: &Part,
) -> Answered {
    let opened = session.opened()?;
    let file_name = file_name(
        &crate::sysml_layout::view_title(&opened.workspace, opened.view()),
        "svg",
    )?;
    let mut scene = super::read::scene_of(session, &opened, measure)?;
    let asked = part.asked(&opened.workspace, opened.view(), &scene)?;
    // The labels' runs first: the scene is laid out with their widths before it is drawn.
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    let width = |text: &str, role: Role| measure.width(role, text);
    // Of a part only its own icons are asked for.
    let area = match &asked {
        None => None,
        Some(asked) => {
            let none = HashSet::new();
            let area = part_of(&mut scene, &Drawing::new(&width, &none), asked);
            // Said once every width it goes by is there.
            if !measure.needs().is_empty() {
                return Ok(Value::Null);
            }
            Some(area.map_err(Fault::Refused)?)
        }
    };
    let of_the_diagram;
    let pictures = if session.guesses {
        of_the_diagram = pictures_of(&scene, client)?;
        &of_the_diagram
    } else {
        &session.platform.icons
    };
    let icons: HashSet<String> = pictures.keys().cloned().collect();
    let drawing = Drawing::new(&width, &icons);
    let list = match &area {
        Some((area, _)) => display_area_of(&scene, &drawing, area),
        None => display_list_of(&scene, &drawing),
    };
    if !measure.needs().is_empty() {
        return Ok(Value::Null);
    }
    if session.guesses && weight_of(&list.items, pictures) > MAX_PICTURES {
        return refused(
            "The icons of this diagram make its SVG too large. Export it as Mermaid or D2 instead, which name them only.",
        );
    }
    let faces = faces_used(&list, &session.platform.faces);
    let text = svg_of(&list, &faces, pictures)?;
    let (area, whole) =
        area.unwrap_or_else(|| (area_of(&scene, &drawing, &list), whole_of(&scene, &drawing)));
    Ok(
        json!({ "file_name": file_name, "format": "svg", "area": area, "diagram_area": whole, "text": text }),
    )
}

#[cfg(all(test, feature = "full"))]
mod tests {
    use super::super::{open_json, tool_json};
    use super::*;

    fn asked(guess: bool, given: Value) -> Value {
        let picture =
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1"/></svg>"#;
        let set = json!({ "prefix": "own", "name": "Own", "licence": "MIT" });
        let entry = |id: &str, event: Value| json!({ "id": id, "type": "change", "at": "t", "event": event });
        let shown = |id: &str, icon: &str| {
            let details = json!({ "icons": [icon] });
            let event = json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": id, "details": details, "at": { "x": 0, "y": 0 } });
            entry(id, event)
        };
        let opened = open_json(
            &json!({ "guess": guess, "entries": [
                entry("1", json!({ "type": "iconsImported", "set": set, "icons": { "a": picture, "b": picture } })),
                shown("2", "go"), shown("3", "own:a"), shown("4", "gone"),
            ] })
            .to_string(),
        );
        let opened: Value = serde_json::from_str(&opened).expect("JSON");
        let mut ask = json!({ "handle": opened["handle"], "name": "export_diagram", "arguments": { "format": "svg" }, "at": "t" });
        for (name, value) in given.as_object().expect("fields") {
            ask[name] = value.clone();
        }
        serde_json::from_str(&tool_json(&ask.to_string())).expect("JSON")
    }

    #[test]
    fn a_server_is_asked_for_the_pictures_of_the_apps_icons_on_the_diagram() {
        assert_eq!(
            asked(true, json!({})),
            json!({ "wants": [{ "want": "iconUrls", "names": ["go", "gone"] }] })
        );
        let said = asked(true, json!({ "iconUrls": { "go": "data:the-go" } }));
        let text = said["answer"]["text"].as_str().expect("a drawing");
        let shown = |url: &str| text.matches(&format!("href=\"{url}\"")).count();
        // On its card and in the key; the one nobody has is left out.
        assert_eq!(shown("data:the-go"), 2);
        assert_eq!(text.matches("<image ").count(), 4);
        assert_eq!(text.matches("data:image/svg+xml;base64,PHN2").count(), 2);
        assert!(text.contains("<metadata>"));
    }

    #[test]
    fn any_other_client_gives_its_pictures_before_and_is_asked_for_none() {
        let said = asked(false, json!({}));
        assert!(
            !said["answer"]["text"]
                .as_str()
                .expect("a drawing")
                .contains("<image ")
        );
    }
}
