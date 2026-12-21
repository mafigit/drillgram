//! The cards a view shows (`cardsOfView`, apps/web `scene/cards.ts`): a model object as a view
//! shows it, where it stands, how large, and what it says and offers.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde::Serialize;
use serde_json::Value;

use crate::boxes::{LINE_COLOURS, can_leave_off, card_size, is_deployment_node, is_sticky_note};
use crate::event::Applied;
use crate::model::{ModelObject, Point, TableColumn, TagGroup, Workspace};
use crate::opened::{contextable, deployed_in, find_view_inside};
use crate::uml::{Side, is_port, port_side};

/// What the reader chose that changes which cards are drawn and what they say (`CardsReader`).
#[derive(Clone, Debug, Default)]
pub struct Reader {
    /// The boxes the reader's tags leave out (`hiddenOf`).
    pub hidden: HashSet<String>,
    /// Sticky notes hidden (J69).
    pub notes_hidden: bool,
    /// The group of tags of the perspective the reader looks through (J12).
    pub perspective: Option<TagGroup>,
}

/// Under a perspective (J12): a card's tag of the perspective's group, a badge in its colour.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Badge {
    pub group: String,
    pub tag: String,
    pub colour: String,
}

/// What a card says and offers (`CardData`), the fields as the reference leaves them out.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardData {
    pub name: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub technology: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instances: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inside: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub holds: Option<bool>,
    pub external: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<TableColumn>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uml: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sysml: Option<Value>,
    pub opens: bool,
    pub context: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub containers: Option<bool>,
    pub parts: usize,
    pub icons: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stuck_on: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port_side: Option<Side>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inline_messages: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub perspective: Option<Badge>,
    pub leavable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub linked_from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub svg: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drawn_text: Option<bool>,
}

/// A card a view shows: where it stands, how big it is, and what it says (`ViewCard`).
#[derive(Clone, Debug, PartialEq)]
pub struct ViewCard {
    pub id: String,
    pub position: Point,
    pub width: f64,
    pub height: f64,
    pub data: CardData,
}

/// Where a layout of the view puts cards (`LaidCards`): a flow as a sequence (J97), a sequence
/// diagram (J107), a timing diagram (J115).
#[derive(Clone, Debug, Default)]
pub struct LaidCards {
    pub sequence: Option<IndexMap<String, Point>>,
    pub interaction: Option<IndexMap<String, Point>>,
    pub timing: Option<IndexMap<String, Point>>,
}

/// The languages of code elements that have an icon (`CODE_LANGUAGES` of
/// apps/web `components/canvas/codeLanguages.ts`): name, icon, what code can be in it.
const CODE_LANGUAGES: &[(&str, Option<&str>, &[&str])] = &[
    (
        "Go",
        Some("go"),
        &[
            "struct",
            "interface",
            "func",
            "method",
            "type",
            "package",
            "const",
        ],
    ),
    (
        "Python",
        Some("python"),
        &[
            "class",
            "function",
            "module",
            "dataclass",
            "protocol",
            "enum",
            "package",
        ],
    ),
    (
        "Rust",
        None,
        &[
            "struct", "enum", "trait", "impl", "fn", "module", "macro", "crate",
        ],
    ),
    (
        "C++",
        Some("cplusplus"),
        &[
            "class",
            "struct",
            "template",
            "function",
            "enum",
            "concept",
            "namespace",
            "header",
        ],
    ),
    (
        "C",
        Some("c"),
        &[
            "struct", "function", "enum", "union", "typedef", "macro", "header",
        ],
    ),
    (
        "Java",
        Some("java"),
        &[
            "class",
            "interface",
            "record",
            "enum",
            "method",
            "annotation",
            "package",
        ],
    ),
    (
        "Kotlin",
        Some("kotlin"),
        &[
            "class",
            "data class",
            "interface",
            "object",
            "function",
            "enum class",
            "package",
        ],
    ),
    (
        "TypeScript",
        Some("typescript"),
        &[
            "class",
            "interface",
            "type",
            "function",
            "enum",
            "module",
            "namespace",
        ],
    ),
    (
        "JavaScript",
        Some("javascript"),
        &["class", "function", "module", "object"],
    ),
    (
        "C#",
        Some("csharp"),
        &[
            "class",
            "interface",
            "record",
            "struct",
            "enum",
            "method",
            "namespace",
        ],
    ),
    (
        "Swift",
        Some("swift"),
        &[
            "struct",
            "class",
            "protocol",
            "enum",
            "actor",
            "func",
            "extension",
        ],
    ),
    (
        "SQL",
        Some("postgresql"),
        &[
            "table",
            "view",
            "index",
            "procedure",
            "function",
            "trigger",
            "schema",
        ],
    ),
];

/// `codeOf`: a code element's technology taken apart, the language it names and the rest; text
/// that starts with no known language, or names what the language has not, is "Other" with the
/// whole text (the longest name first: "C++" and "C#" before "C").
pub(crate) fn code_of(technology: Option<&str>) -> (&'static str, Option<&'static str>, String) {
    let text = crate::js::trim(technology.unwrap_or(""));
    let mut by_length: Vec<_> = CODE_LANGUAGES.iter().collect();
    // A stable sort, as JavaScript's: languages of one length keep their order.
    by_length.sort_by_key(|l| std::cmp::Reverse(crate::js::length(l.0)));
    let found = by_length
        .into_iter()
        .find(|(name, _, _)| text == *name || text.starts_with(&format!("{name} ")));
    if let Some((name, icon, constructs)) = found {
        // The names are ASCII: their bytes are their UTF-16 units.
        let construct = crate::js::trim(&text[name.len()..]);
        if construct.is_empty() || constructs.contains(&construct) {
            return (name, *icon, construct.to_string());
        }
    }
    ("Other", None, text.to_string())
}

/// `languageIcon`: the icon of the language a code element is written in.
pub fn language_icon(technology: Option<&str>) -> Option<&'static str> {
    code_of(technology).1
}

/// The UML control nodes of an activity (`UML_CONTROL_NODES`): nothing inside to open.
fn is_uml_control_node(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "InitialNode"
                | "ActivityFinalNode"
                | "FlowFinalNode"
                | "DecisionNode"
                | "MergeNode"
                | "ForkNode"
                | "JoinNode"
        )
    )
}

/// `sysmlSign(m) !== undefined`: a SysML box drawn as a sign alone, no card.
fn has_sysml_sign(metaclass: Option<&str>) -> bool {
    crate::sysml_data::is_junction(metaclass) || crate::sysml_data::is_control_node(metaclass)
}

fn metaclass(data: Option<&Value>) -> Option<&str> {
    data.and_then(|d| d.get("metaclass"))
        .and_then(Value::as_str)
}

/// `tagColour`: a tag's colour by its place in its group, from the fifth colour on.
pub fn tag_colour(group: &TagGroup, tag_id: &str) -> &'static str {
    let at = group.tags.iter().position(|t| t.id == tag_id).unwrap_or(0);
    LINE_COLOURS[(at + 4) % LINE_COLOURS.len()]
}

/// `linkedFrom`: the names of the workspaces a box came from, in words.
pub fn linked_from(object: &ModelObject) -> Option<String> {
    let mut names: Vec<&str> = Vec::new();
    for link in object.sources.iter().flatten() {
        if !names.contains(&link.workspace_name.as_str()) {
            names.push(&link.workspace_name);
        }
    }
    match names.as_slice() {
        [] => None,
        [one] => Some((*one).to_string()),
        [rest @ .., last] => Some(format!("{} and {last}", rest.join(", "))),
    }
}

/// `inlineMessageLines`: an inline interaction's messages, a line each, by the names of the boxes.
pub(crate) fn inline_message_lines(
    ws: &Workspace,
    interaction: Option<&str>,
    names: &HashMap<&str, &str>,
) -> Vec<String> {
    let Some(found) = interaction.and_then(|id| ws.interactions.as_ref()?.get(id)) else {
        return Vec::new();
    };
    let fragments = found
        .get("fragments")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let name = |id: Option<&Value>| {
        let id = id.and_then(Value::as_str).unwrap_or("");
        names.get(id).copied().unwrap_or(id).to_string()
    };
    crate::interactions::messages(fragments)
        .into_iter()
        .map(|m| {
            // As a template literal writes it: a missing text "undefined", null "null".
            let text = match m.get("text") {
                None => "undefined".to_string(),
                Some(Value::Null) => "null".to_string(),
                Some(v) => crate::js::value_string(v),
            };
            format!("{} → {}: {text}", name(m.get("from")), name(m.get("to")))
        })
        .collect()
}

/// `cardsOfView`: the cards the view shows, `ws` with that view opened, the containers first so
/// that what is in them is drawn over them. `locked`: only a System Context view there is opens.
pub fn cards_of_view(
    ws: &Workspace,
    view_id: &str,
    reader: &Reader,
    laid: &LaidCards,
    locked: bool,
) -> Applied<Vec<ViewCard>> {
    let view = crate::boxes::find_view(ws, view_id)
        .ok_or_else(|| crate::event::NotApplied::Odd(format!("cardsOfView: no view {view_id}")))?;
    let names: HashMap<&str, &str> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), o.name.as_str()))
        .collect();
    // A port stands on its box's border, not inside it (J153).
    let mut parts: HashMap<Option<&str>, usize> = HashMap::new();
    for o in &ws.model.objects {
        if !is_port(Some(o)) {
            *parts.entry(o.parent.as_deref()).or_default() += 1;
        }
    }
    let with_containers: HashSet<Option<&str>> = ws
        .model
        .objects
        .iter()
        .filter(|o| o.kind == "container")
        .map(|o| o.parent.as_deref())
        .collect();
    let attached = |id: &str| view.attached.as_ref().and_then(|a| a.get(id));
    // What runs inside a deployment node (J83), row by row as it stands on its diagram.
    let mut inside: HashMap<&str, Vec<String>> = HashMap::new();
    for node in &ws.model.objects {
        if !is_deployment_node(Some(node)) || !view.positions.contains_key(&node.id) {
            continue;
        }
        let inner = find_view_inside(ws, &node.id);
        let mut held: Vec<&ModelObject> = ws
            .model
            .objects
            .iter()
            .filter(|o| {
                (o.parent.as_deref() == Some(node.id.as_str())
                    && !is_sticky_note(Some(o))
                    && !is_port(Some(o)))
                    || deployed_in(ws, &node.id, &o.id)
            })
            .collect();
        let at = |id: &str| {
            inner
                .and_then(|v| v.positions.get(id).copied())
                .unwrap_or(Point {
                    x: f64::INFINITY,
                    y: f64::INFINITY,
                })
        };
        if !held.is_empty() {
            held.sort_by(|a, b| {
                let (pa, pb) = (at(&a.id), at(&b.id));
                compare(pa.y - pb.y).then_with(|| compare(pa.x - pb.x))
            });
            inside.insert(&node.id, held.iter().map(|o| o.name.clone()).collect());
        }
    }
    let nesting = crate::nesting::nested_cards(ws, view);
    let depth_of = |id: &str| {
        let mut depth = 0;
        let mut at = nesting.get(id);
        while let Some(above) = at {
            if depth > nesting.len() {
                break;
            }
            depth += 1;
            at = nesting.get(above.as_str());
        }
        depth
    };
    let holders: HashSet<&str> = nesting.values().map(String::as_str).collect();
    let group = reader.perspective.as_ref();
    let badge_of = |o: &ModelObject| {
        let group = group?;
        let has: HashSet<&str> = o.tags.iter().flatten().map(String::as_str).collect();
        // `tagsOf` walks the workspace's groups; the perspective's group is found there by its id.
        let tag = ws
            .tags
            .iter()
            .flatten()
            .filter(|g| g.id == group.id)
            .flat_map(|g| g.tags.iter())
            .find(|t| has.contains(t.id.as_str()))?;
        Some(Badge {
            group: group.name.clone(),
            tag: tag.name.clone(),
            colour: tag_colour(group, &tag.id).to_string(),
        })
    };
    let mut cards = Vec::new();
    for o in &ws.model.objects {
        let Some(placed) = view.positions.get(&o.id) else {
            continue;
        };
        if (reader.notes_hidden && is_sticky_note(Some(o))) || reader.hidden.contains(&o.id) {
            continue;
        }
        let position = laid
            .sequence
            .as_ref()
            .and_then(|l| l.get(&o.id))
            .or_else(|| laid.interaction.as_ref().and_then(|l| l.get(&o.id)))
            .or_else(|| laid.timing.as_ref().and_then(|l| l.get(&o.id)))
            .copied()
            .unwrap_or(*placed);
        let size = card_size(view, &o.id);
        let on = attached(&o.id);
        let stuck_on = match on {
            Some(on) if !is_port(Some(o)) => names.get(on.as_str()).map(|n| (*n).to_string()),
            _ => None,
        };
        let port_side = match on {
            Some(on) if is_port(Some(o)) && view.positions.contains_key(on) => {
                let (box_at, box_size) = (view.positions[on], card_size(view, on));
                Some(port_side(
                    crate::frames::Rect {
                        x: box_at.x,
                        y: box_at.y,
                        width: box_size.width,
                        height: box_size.height,
                    },
                    crate::frames::Rect {
                        x: placed.x,
                        y: placed.y,
                        width: size.width,
                        height: size.height,
                    },
                ))
            }
            _ => None,
        };
        let uml_metaclass = metaclass(o.uml.as_ref());
        let opens = !is_sticky_note(Some(o))
            && !is_uml_control_node(uml_metaclass)
            && !(o.uml.is_none() && has_sysml_sign(metaclass(o.sysml.as_ref())))
            && !is_port(Some(o))
            && (o.kind != "person" || parts.contains_key(&Some(o.id.as_str())));
        let context = contextable(Some(o))
            && (!locked
                || ws
                    .views
                    .iter()
                    .any(|v| v.context.as_deref() == Some(o.id.as_str())));
        let icons = match &o.icons {
            Some(icons) => icons.clone(),
            None if o.kind == "code" => language_icon(o.technology.as_deref())
                .map(str::to_string)
                .into_iter()
                .collect(),
            None => Vec::new(),
        };
        let inline_messages = (uml_metaclass == Some("Interaction")).then(|| {
            let interaction = o
                .uml
                .as_ref()
                .and_then(|u| u.get("interaction"))
                .and_then(Value::as_str);
            inline_message_lines(ws, interaction, &names)
        });
        let data = CardData {
            name: o.name.clone(),
            kind: o.kind.clone(),
            description: o.description.clone(),
            technology: o.technology.clone(),
            instances: o.instances.clone().filter(|i| !i.is_empty()),
            inside: inside.get(o.id.as_str()).cloned(),
            holds: holders.contains(o.id.as_str()).then_some(true),
            external: o.external == Some(true),
            shape: o.shape.clone(),
            columns: o.columns.clone(),
            uml: o.uml.clone(),
            sysml: o.sysml.clone(),
            opens,
            context,
            containers: with_containers
                .contains(&Some(o.id.as_str()))
                .then_some(true),
            parts: parts.get(&Some(o.id.as_str())).copied().unwrap_or(0),
            icons,
            stuck_on,
            port_side,
            inline_messages,
            fill: o.fill.clone().filter(|f| !f.is_empty()),
            perspective: if group.is_some() { badge_of(o) } else { None },
            leavable: can_leave_off(ws, view, &o.id)?,
            linked_from: o.sources.as_ref().and_then(|_| linked_from(o)),
            svg: o.svg.clone(),
            drawn_text: (o.drawn_text == Some(true)).then_some(true),
        };
        cards.push(ViewCard {
            id: o.id.clone(),
            position,
            width: size.width,
            height: size.height,
            data,
        });
    }
    // The containers first, so the picture draws what is in them over them.
    if !nesting.is_empty() {
        cards.sort_by_key(|card| depth_of(&card.id));
    }
    Ok(cards)
}

/// A comparator's number as JavaScript's sort reads it: NaN is "the same".
fn compare(n: f64) -> std::cmp::Ordering {
    if n < 0.0 {
        std::cmp::Ordering::Less
    } else if n > 0.0 {
        std::cmp::Ordering::Greater
    } else {
        std::cmp::Ordering::Equal
    }
}
