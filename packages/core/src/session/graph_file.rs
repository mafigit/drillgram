//! The files the dialog of the model's graph saves (J98), for a native editor (#105), as apps/web `graphFile`
//! (`session/modelGraph.ts`) and `graphSvg` (`export/graphSvg.ts`) write them: the drawing with its title and its
//! key, each box where the client has it, and the model as nodes and edges for a graph database.

use std::collections::HashMap;

use serde_json::{Value, json};

use super::about::graph_of;
use super::graph_view::{EDGES, drawn};
use super::svg::{COLOURS, escape_xml, file_name, item_svg, marker, n};
use super::{Answered, Fault, Session};
use crate::display::cards::kind_icon;
use crate::display::{Arrowhead, Paint, text};
use crate::force_layout::edge_ends;
use crate::js::number_string;
use crate::sysml_layout::view_title;
use crate::text::wrap::truncate;
use crate::text::{Measure, Role};

const MARGIN: f64 = 32.0;
const GAP: f64 = 24.0;
/// `NODE`: the room of its icon at the left, and beside that and its words.
const ICON: f64 = 28.0;
const PAD_X: f64 = 10.0;

type Written = Result<String, Fault>;

/// `graphFile`.
pub(super) fn file(session: &mut Session, asked: &Value, measure: &Measure) -> Answered {
    // As `called` has it; the open view is asked for only where the client did not say.
    let name = match &session.name {
        Some(name) => name.clone(),
        None => {
            let opened = session.opened()?;
            view_title(&opened.workspace, opened.view())
        }
    };
    let format = asked["format"].as_str().unwrap_or_default();
    if !["svg", "png", "json"].contains(&format) {
        return Err(Fault::Refused(
            "The graph is saved as svg, png or json.".into(),
        ));
    }
    let ws = session.history.now();
    let text = if format == "json" {
        let (nodes, edges) = graph_of(ws);
        let graph = json!({ "name": name, "nodes": nodes, "edges": edges });
        // Two blanks a level, as JavaScript indents it; the graph holds no number.
        serde_json::to_string_pretty(&graph).expect("it is JSON") + "\n"
    } else {
        svg(
            &format!("{name}: model graph"),
            &drawn(ws, measure),
            &places(&asked["places"])?,
            measure,
        )?
    };
    Ok(json!({ "name": file_name(&format!("{name} graph"), format)?, "text": text }))
}

/// Where the middle of each box is, by its id.
fn places(asked: &Value) -> Result<HashMap<&str, (f64, f64)>, Fault> {
    let wrong = || Fault::Refused("A place is {x, y}, by the id of its box.".into());
    if asked.is_null() {
        return Ok(HashMap::new());
    }
    (asked.as_object().ok_or_else(wrong)?.iter())
        .map(|(id, at)| {
            let of = |key: &str| at[key].as_f64().ok_or_else(wrong);
            Ok((id.as_str(), (of("x")?, of("y")?)))
        })
        .collect()
}

/// A box of the graph, at its place.
struct Node<'a> {
    id: &'a str,
    at: (f64, f64),
    size: (f64, f64),
    name: &'a str,
    kind: &'a str,
    /// What its card says it is: "Container: Go".
    says: &'a str,
    external: bool,
}

fn word<'v>(of: &'v Value, key: &str) -> &'v str {
    of[key].as_str().unwrap_or_default()
}

fn colour(token: &str) -> &'static str {
    let found = COLOURS.iter().find(|(name, _)| *name == token);
    found.map_or("undefined", |(_, hex)| hex)
}

/// `svgText`: one line, its middle at `y`; from `x` on, or `centred` on it.
fn line(at: (f64, f64), said: &str, font: (f64, f64), token: &str, centred: bool) -> Written {
    let item = text(at.0, at.1, said, font.0, font.1, paint(token));
    let item = if centred { item } else { item.anchor("start") };
    item_svg(&item, &indexmap::IndexMap::new())
}

fn paint(token: &str) -> Paint {
    Paint::Colour(colour(token).to_string())
}

fn icon(kind: &str, x: f64, y: f64, size: f64) -> Written {
    let item = kind_icon(kind, x, y, size, paint(&format!("kind-{kind}")));
    item_svg(&item, &indexmap::IndexMap::new())
}

fn opening(width: f64, height: f64) -> String {
    let (width, height) = (number_string(width), number_string(height));
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" text-rendering="geometricPrecision">"#
    )
}

/// How a kind of edge is dashed.
fn dashed(dashes: Option<&str>) -> String {
    dashes.map_or(String::new(), |dashes| {
        format!(r#" stroke-dasharray="{dashes}""#)
    })
}

/// `graphSvg` of what `graphDrawn` says and of where each box is.
fn svg(title: &str, graph: &Value, at: &HashMap<&str, (f64, f64)>, measure: &Measure) -> Written {
    let none: Vec<Value> = vec![];
    let list = |key: &str| graph[key].as_array().unwrap_or(&none);
    let nodes: Vec<Node> = (list("nodes").iter())
        .filter_map(|node| {
            let id = word(node, "id");
            Some(Node {
                id,
                at: *at.get(id)?,
                size: (node["width"].as_f64()?, node["height"].as_f64()?),
                name: word(node, "name"),
                kind: word(node, "kind"),
                says: word(node, "type"),
                external: node["external"] == true,
            })
        })
        .collect();
    let heading = line(
        (MARGIN, MARGIN + 10.0),
        title,
        (16.0, 600.0),
        "foreground",
        false,
    )?;
    let title_width = measure.width(Role::Title, title);
    if nodes.is_empty() {
        return Ok([
            opening((title_width + 2.0 * MARGIN).ceil(), 2.0 * MARGIN + 20.0),
            format!(
                r#"<rect width="100%" height="100%" fill="{}"/>"#,
                colour("canvas")
            ),
            heading,
            "</svg>".into(),
        ]
        .join("\n"));
    }
    let least = |of: fn(&Node) -> f64| nodes.iter().map(of).fold(f64::INFINITY, f64::min);
    let most = |of: fn(&Node) -> f64| nodes.iter().map(of).fold(f64::NEG_INFINITY, f64::max);
    let left = least(|node| node.at.0 - node.size.0 / 2.0);
    let right = most(|node| node.at.0 + node.size.0 / 2.0);
    let top = least(|node| node.at.1 - node.size.1 / 2.0);
    let bottom = most(|node| node.at.1 + node.size.1 / 2.0);

    let mut kinds: Vec<&str> = vec![];
    for node in &nodes {
        if !kinds.contains(&node.kind) {
            kinds.push(node.kind);
        }
    }
    let looks: Vec<_> = (EDGES.iter())
        .filter(|(kind, ..)| list("edges").iter().any(|edge| edge["type"] == *kind))
        .collect();
    let rows: Vec<&str> = (kinds.iter())
        .map(|kind| crate::scene::frames::kind_label(kind).unwrap_or_default())
        .chain(looks.iter().map(|(_, _, words, ..)| *words))
        .collect();
    let widest = (rows.iter())
        .map(|row| measure.width(Role::Small, row))
        .fold(f64::NEG_INFINITY, f64::max);
    let key_width = (widest + 28.0 + 24.0).ceil();
    let key_height = 30.0 + rows.len() as f64 * 22.0;

    let diagram_top = MARGIN + 20.0 + GAP;
    let width = ((right - left).max(title_width).max(key_width) + 2.0 * MARGIN).ceil();
    let height = (diagram_top + (bottom - top) + GAP + key_height + MARGIN).ceil();
    let ink = colour("muted-foreground");

    let arrow = Arrowhead {
        head: "closed",
        paint: paint("muted-foreground"),
    };
    let mut out = vec![
        opening(width, height),
        format!("<title>{}</title>", escape_xml(title)),
        format!("<defs>{}</defs>", marker(&arrow, "graph-arrow")?),
        format!(
            r#"<rect width="{}" height="{}" fill="{}"/>"#,
            number_string(width),
            number_string(height),
            colour("canvas")
        ),
        heading,
        format!(
            r#"<g transform="translate({} {})">"#,
            n(MARGIN - left),
            n(diagram_top - top)
        ),
    ];
    let by_id: HashMap<&str, &Node> = nodes.iter().map(|node| (node.id, node)).collect();
    for edge in list("edges") {
        let ends = (by_id.get(word(edge, "from")), by_id.get(word(edge, "to")));
        let (Some(from), Some(to)) = ends else {
            continue;
        };
        let Some((kind, _, _, wide, dashes)) =
            looks.iter().find(|(kind, ..)| edge["type"] == *kind)
        else {
            continue;
        };
        let [(x1, y1), (x2, y2)] = edge_ends((from.size, from.at), (to.size, to.at));
        out.push(format!(
            r#"<path data-edge="{kind}" d="M{} {}L{} {}" fill="none" stroke="{ink}" stroke-width="{}"{}{}/>"#,
            n(x1),
            n(y1),
            n(x2),
            n(y2),
            number_string(*wide),
            dashed(*dashes),
            if *kind == "connection" {
                r#" marker-end="url(#graph-arrow)""#
            } else {
                r#" stroke-opacity="0.7""#
            }
        ));
        let says = word(edge, "says");
        if says.is_empty() {
            continue;
        }
        let wide = measure.width(Role::GraphLabel, says) + 10.0;
        let (x, y) = ((x1 + x2) / 2.0, (y1 + y2) / 2.0);
        out.push(format!(
            r#"<rect x="{}" y="{}" width="{}" height="18" rx="4" fill="{}" fill-opacity="0.9"/>"#,
            n(x - wide / 2.0),
            n(y - 9.0),
            n(wide),
            colour("canvas")
        ));
        out.push(line((x, y), says, (11.0, 500.0), "foreground", true)?);
    }
    for node in &nodes {
        let (width, height) = node.size;
        let (x, y) = (node.at.0 - width / 2.0, node.at.1 - height / 2.0);
        let room = width - ICON - 2.0 * PAD_X;
        let (fill, stroke, dashes) = if node.external {
            ("muted", ink, Some("4 3"))
        } else {
            ("card", colour(&format!("kind-{}", node.kind)), None)
        };
        let words = x + PAD_X + ICON;
        let name = truncate(measure, Role::Heading, node.name, room);
        let says = truncate(measure, Role::Description, node.says, room);
        out.push(format!(
            r#"<g data-node="{}"><rect x="{}" y="{}" width="{}" height="{}" rx="10" fill="{}" stroke="{stroke}" stroke-width="1.5"{}/>{}{}{}</g>"#,
            escape_xml(node.id),
            n(x + 0.5),
            n(y + 0.5),
            number_string(width - 1.0),
            number_string(height - 1.0),
            colour(fill),
            dashed(dashes),
            icon(node.kind, x + PAD_X, node.at.1 - 8.0, 16.0)?,
            line((words, node.at.1 - 8.0), &name, (13.0, 600.0), "foreground", false)?,
            line((words, node.at.1 + 9.0), &says, (11.0, 400.0), "muted-foreground", false)?,
        ));
    }
    out.push("</g>".into());

    let key_top = diagram_top + (bottom - top) + GAP;
    let row = |i: usize| i as f64 * 22.0;
    out.push(format!(
        r#"<rect x="{}" y="{}" width="{}" height="{}" rx="14" fill="{}" stroke="{}"/>"#,
        number_string(MARGIN + 0.5),
        n(key_top + 0.5),
        number_string(key_width - 1.0),
        number_string(key_height - 1.0),
        colour("popover"),
        colour("border")
    ));
    let key = (MARGIN + 12.0, key_top + 16.0);
    out.push(line(key, "KEY", (12.0, 500.0), "muted-foreground", false)?);
    for (i, kind) in kinds.iter().enumerate() {
        out.push(icon(kind, MARGIN + 12.0, key_top + 30.0 + row(i), 14.0)?);
    }
    for (i, (_, _, _, wide, dashes)) in looks.iter().enumerate() {
        out.push(format!(
            r#"<path d="M{} {}h16" stroke="{ink}" stroke-width="{}"{}/>"#,
            number_string(MARGIN + 12.0),
            number_string(key_top + 37.0 + row(kinds.len() + i)),
            number_string(*wide),
            dashed(*dashes)
        ));
    }
    for (i, said) in rows.iter().enumerate() {
        let at = (MARGIN + 40.0, key_top + 37.0 + row(i));
        out.push(line(at, said, (12.0, 400.0), "foreground", false)?);
    }
    out.push("</svg>".into());
    Ok(out.join("\n"))
}
