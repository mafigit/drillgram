//! What a view shows (#116, stage 2.4 of #105): its cards, lines, frames and key, as `sceneOfView`
//! (apps/web `scene/scene.ts`) gives them, and how they are drawn. A plain function of the
//! workspace and of what a platform works out: the size of a label, the routes the layout engine
//! laid. A view the core cannot draw yet would answer "not ported", by family (`SCENE_NOT_PORTED`):
//! since interactions (#116, slice 3) there is none.

pub mod cards;
pub mod frame_lines;
pub mod frames;
pub mod geometry;
pub mod interaction;
pub mod key;
pub mod lines;
pub mod sequence;
pub mod shapes;
pub mod timing;

use indexmap::IndexMap;
use serde::Serialize;
use serde_json::Value;

use crate::boxes::{card_size, is_deployment_node, is_infrastructure_node, object};
use crate::event::{Applied, NotApplied};
use crate::frames::Rect;
use crate::model::{Point, Record, Size, TagGroup, View, Workspace};
use crate::quick::{HashMap, HashSet};
use cards::{CardData, LaidCards, Reader, ViewCard, cards_of_view};
use frame_lines::{BoundaryLine, boundary_lines_of, frame_lines_of, outside_of};
use frames::{
    Boundary, CardBoxes, GroupFrame, Route, Routes, boundary_of, course_of, enclosure_of,
    group_frames_of, tethers_of,
};
use geometry::{joins, route_path};
use lines::{ViewLine, lines_of_view};

/// The families of views the core does not draw yet: each answers "not ported" with its name.
pub const SCENE_NOT_PORTED: &[&str] = &[];

/// The room around a label's text (`PADDING` of apps/web canvas/labelSize.ts, `label-bg-padding`
/// of ConnectionEdge.vue) and the height of its line (`LINE_HEIGHT`).
const LABEL_PAD_X: f64 = 6.0;
const LABEL_PAD_Y: f64 = 3.0;
const LABEL_LINE: f64 = 16.0;

/// The box a line's label takes, its text so wide in the role `label` (`labelBox` of
/// labelSize.ts): what the scene gives a label the core measures itself (`measure: "core"`).
pub fn label_box(width: f64) -> Size {
    Size {
        width: width.ceil() + 2.0 * LABEL_PAD_X,
        height: LABEL_LINE + 2.0 * LABEL_PAD_Y,
    }
}

/// What a view's scene is made from besides the workspace and the view (`SceneInput`).
pub struct SceneInput<'a> {
    pub reader: Reader,
    pub label_size: &'a dyn Fn(&str) -> Size,
    pub routes: Routes,
    pub frame_routes: Routes,
    pub icon_title: &'a dyn Fn(&str) -> String,
    /// How wide an icon's picture is for its height; a square is 1.
    pub icon_ratio: &'a dyn Fn(&str) -> f64,
    pub locked: bool,
}

/// A card where it is on the diagram (`SceneCard`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneCard {
    /// The box it shows, for a client that lets its cards be touched.
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(flatten)]
    pub data: CardData,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub faded: Option<bool>,
}

/// A line as the canvas draws it (`SceneConnector`).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneConnector {
    /// The line of the view it draws (`ViewLine`), its connection's id; none for a message of a
    /// sequence or timing diagram and a line to the frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub path: String,
    pub points: Vec<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_at: Option<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_frame: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colour: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lifted: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uml: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sysml: Option<Value>,
}

/// A frame around some cards (`SceneGroup`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneGroup {
    pub name: String,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub group_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colour: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The boundary of the box around the opened one (J96).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneEnclosing {
    pub name: String,
    pub kind: String,
    pub tag: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// A line from a sticky note to what it is stuck on, as the scene says it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneTether {
    pub from: Point,
    pub to: Point,
}

/// The dashed line down from a participant of a flow drawn as a sequence (J97), or from a
/// lifeline of a sequence diagram (J107).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneLifeline {
    pub x: f64,
    pub top: f64,
    pub bottom: f64,
}

/// What a sequence diagram (J107) adds to the scene (`SceneInteraction`): its fragments,
/// activations, destroyed lifelines and SysML's event occurrences.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneInteraction {
    pub fragments: Vec<interaction::LaidFragment>,
    pub activations: Vec<interaction::Activation>,
    /// Where a destroyed lifeline ends.
    pub destroyed: Vec<Point>,
    pub events: Vec<interaction::EventMark>,
}

/// What a timing diagram (J115) adds to the scene (`SceneTiming`): its bands, constraints and axis.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneTiming {
    pub bands: Vec<timing::TimingBand>,
    pub constraints: Vec<timing::LaidConstraint>,
    pub axis: timing::Axis,
}

/// A custom icon the file names in its metadata (#104).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SceneIcon {
    pub svg: String,
    pub credit: String,
}

/// What the export draws: the open diagram (`Scene`).
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene {
    pub title: String,
    pub file: String,
    pub cards: Vec<SceneCard>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left_off: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_icons: Option<IndexMap<String, SceneIcon>>,
    pub connectors: Vec<SceneConnector>,
    pub tethers: Vec<SceneTether>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lifelines: Option<Vec<SceneLifeline>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub interaction: Option<SceneInteraction>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timing: Option<SceneTiming>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boundary: Option<Boundary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enclosing: Option<SceneEnclosing>,
    pub groups: Vec<SceneGroup>,
    pub key: Value,
    pub meanings: Record<String>,
}

const OVERVIEW: &str = "Overview";

/// The C4 diagram a view is, read off what it shows (`viewType`, J93); none where C4 has none.
pub fn view_type(ws: &Workspace, view: &View) -> Option<&'static str> {
    if crate::sysml::nearest_notation(ws, view) != Some("c4") {
        return None;
    }
    if view.flow.is_some() {
        return Some("Dynamic");
    }
    if view.interaction.is_some() {
        return None;
    }
    if view.context.is_some() {
        return Some("System Context");
    }
    let scope = view.scope.as_deref().and_then(|s| object(ws, s));
    if is_deployment_node(scope) || is_infrastructure_node(scope) {
        return Some("Deployment");
    }
    if view.name.is_some() {
        if view
            .positions
            .keys()
            .any(|id| is_deployment_node(object(ws, id)))
        {
            return Some("Deployment");
        }
        if view.groups.iter().flatten().any(|g| {
            g.group_type
                .as_deref()
                .is_some_and(|t| t.starts_with("Deployment Node"))
        }) {
            return Some("Deployment");
        }
    }
    if view.scope.is_none() {
        return Some("System Landscape");
    }
    match scope.map(|o| o.kind.as_str()) {
        Some("softwareSystem") => Some("Container"),
        Some("container") => Some("Component"),
        Some("component") => Some("Code"),
        _ => None,
    }
}

/// `diagramScope`: the scope a typed title names after its type.
fn diagram_scope(ws: &Workspace, view: &View) -> String {
    let named = |id: Option<&str>| id.and_then(|id| object(ws, id));
    if let Some(context) = &view.context {
        return named(Some(context)).map_or(String::new(), |o| o.name.clone());
    }
    let scope = named(view.scope.as_deref());
    let around = scope
        .filter(|s| s.kind == "container")
        .and_then(|s| named(s.parent.as_deref()));
    let about = if view.scope.is_none() {
        OVERVIEW.to_string()
    } else {
        format!(
            "{}{}",
            around.map_or(String::new(), |a| format!("{} - ", a.name)),
            scope.map_or("", |s| s.name.as_str())
        )
    };
    match &view.name {
        None => about,
        Some(name) => format!("{about} - {name}"),
    }
}

/// `diagramTitle`: the title C4 gives a diagram, its type and its scope (J93).
pub fn diagram_title(ws: &Workspace, view: &View) -> String {
    let kind = view_type(ws, view);
    if view.interaction.is_some()
        && let Some(name) = &view.name
    {
        return format!("sd {name}");
    }
    match kind {
        None => crate::sysml_layout::view_title(ws, view),
        Some(kind) => format!("{kind} View: {}", diagram_scope(ws, view)),
    }
}

/// `cardsOnFrame`: the cards where they stand, those of its box's own ports put on its frame
/// (J109) on the side they stand nearest.
fn cards_on_frame(
    ws: &Workspace,
    view: &View,
    cards: Vec<ViewCard>,
    frame: Option<Rect>,
) -> Vec<ViewCard> {
    let Some(frame) = frame else {
        return cards;
    };
    let mut places: HashMap<&str, (Point, crate::uml::Side)> = HashMap::default();
    for id in frames::frame_ports(ws, view) {
        let Some(wanted) = view.positions.get(id) else {
            continue;
        };
        let size = card_size(view, id);
        let at = crate::uml::port_place(frame, size, *wanted);
        let side = crate::uml::port_side(
            frame,
            Rect {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            },
        );
        places.insert(id, (at, side));
    }
    cards
        .into_iter()
        .map(|mut card| {
            if let Some((at, side)) = places.get(card.id.as_str()) {
                card.position = *at;
                card.data.port_side = Some(*side);
            }
            card
        })
        .collect()
}

/// `boxesOf`: the boxes of cards by id, where they stand.
fn boxes_of(cards: &[ViewCard]) -> CardBoxes {
    cards
        .iter()
        .map(|c| {
            (
                c.id.clone(),
                Rect {
                    x: c.position.x,
                    y: c.position.y,
                    width: c.width,
                    height: c.height,
                },
            )
        })
        .collect()
}

/// A line's course: the line, the points it runs through, where the engine put its label.
pub struct Course {
    pub line: ViewLine,
    pub points: Vec<Point>,
    pub corner: Option<Point>,
}

/// What a view is drawn from (`viewPartsOf`).
pub struct ViewParts<'w> {
    pub view: &'w View,
    pub sequence: Option<sequence::SequenceLayout>,
    pub interaction: Option<interaction::InteractionLayout>,
    pub timing: Option<timing::TimingLayout>,
    pub events: Vec<interaction::EventMark>,
    pub cards: Vec<ViewCard>,
    pub lines: Vec<ViewLine>,
    pub frame: Option<Boundary>,
    pub boxes: CardBoxes,
    pub enclosure: Option<frames::Enclosure>,
    pub groups: Vec<GroupFrame>,
    pub frame_lines: Vec<BoundaryLine>,
    pub courses: Vec<Course>,
    pub key: Value,
}

/// `viewPartsOf`: its cards where they stand, its lines' courses, its frames and its key.
pub fn view_parts_of<'w>(
    ws: &'w Workspace,
    view_id: &str,
    input: &SceneInput,
) -> Applied<ViewParts<'w>> {
    let view = crate::boxes::find_view(ws, view_id)
        .ok_or_else(|| NotApplied::Odd(format!("sceneOfView: no view {view_id}")))?;
    let sequence = sequence::sequence_of_view(ws, view, input.label_size);
    let interaction = interaction::interaction_laid_of(ws, view, input.label_size)?;
    let timing = timing::timing_laid_of(ws, view, input.label_size)?;
    let events = interaction::interaction_events_of(ws, view, interaction.as_ref())?;
    let laid = LaidCards {
        sequence: sequence.as_ref().map(|s| {
            s.cards
                .iter()
                .map(|(id, at)| (id.clone(), Point { x: at.x, y: at.y }))
                .collect()
        }),
        interaction: interaction.as_ref().map(|l| {
            l.cards
                .iter()
                .map(|(id, at)| (id.clone(), Point { x: at.x, y: at.y }))
                .collect()
        }),
        timing: timing.as_ref().map(|l| {
            l.cards
                .iter()
                .map(|(id, at)| (id.clone(), Point { x: at.x, y: at.y }))
                .collect()
        }),
    };
    let laid_cards = cards_of_view(ws, view_id, &input.reader, &laid, input.locked)?;
    let lines = lines_of_view(ws, view_id, &input.reader.hidden);
    // The frame goes round the cards inside it, not its ports, which then stand on it.
    let frame = boundary_of(
        ws,
        view,
        &boxes_of(&laid_cards),
        &lines,
        &input.routes,
        input.label_size,
        sequence.as_ref().map(|s| s.boundary),
    );
    // As a sequence the cards stand where it puts them, its box's ports too.
    let on_frame = frame
        .as_ref()
        .map(Boundary::rect)
        .filter(|_| sequence.is_none());
    let cards = cards_on_frame(ws, view, laid_cards, on_frame);
    let boxes = boxes_of(&cards);
    let shapes: HashMap<&str, Option<&str>> = cards
        .iter()
        .map(|c| (c.id.as_str(), c.data.shape.as_deref()))
        .collect();
    let enclosure = enclosure_of(ws, view, frame.as_ref().map(Boundary::rect), &boxes);
    let notes: HashSet<String> = ws
        .model
        .objects
        .iter()
        .filter(|o| crate::boxes::is_sticky_note(Some(o)))
        .map(|o| o.id.clone())
        .collect();
    let groups = group_frames_of(view, &boxes, &notes);
    let frame_lines = match &frame {
        Some(frame) => {
            let named: Vec<(&str, &str)> = cards
                .iter()
                .map(|c| (c.id.as_str(), c.data.name.as_str()))
                .collect();
            boundary_lines_of(
                &frame.rect(),
                &outside_of(ws, view, &boxes),
                &frame_lines_of(ws, view, &named, &lines),
                &input.frame_routes,
                input.label_size,
            )
        }
        None => Vec::new(),
    };
    let shape_of = |id: &str| shapes.get(id).copied().flatten().map(str::to_string);
    let courses = lines
        .iter()
        .filter_map(|line| {
            let (from, to) = (boxes.get(&line.from)?, boxes.get(&line.to)?);
            let drawn = input
                .routes
                .get(&line.id)
                .filter(|d: &&Route| joins(&d.route, from, to));
            Some(Course {
                line: line.clone(),
                points: course_of(line, from, to, &input.routes, &shape_of),
                corner: drawn.and_then(|d| d.label_at),
            })
        })
        .collect();
    let key = key::key_of_view(&key::KeyInput {
        cards: &cards,
        lines: &lines,
        flow: view.flow.is_some(),
        communication: crate::communication::is_communication_view(Some(view)),
        sequence: sequence.as_ref(),
        interaction: interaction.as_ref(),
        timing: timing.as_ref(),
        events: &events,
        boundary: frame.as_ref(),
        to_frame: !frame_lines.is_empty(),
        enclosure: enclosure.as_ref(),
        groups: &groups,
        icon_title: input.icon_title,
        perspective: input.reader.perspective.as_ref(),
    });
    Ok(ViewParts {
        view,
        sequence,
        interaction,
        timing,
        events,
        cards,
        lines,
        frame,
        boxes,
        enclosure,
        groups,
        frame_lines,
        courses,
        key,
    })
}

/// `iconSetInWords`: a set in words, "Acme symbols, Own work, by Acme Ltd".
fn icon_set_in_words(set: &crate::model::CustomIconSet) -> String {
    let mut words = vec![
        set.name.clone(),
        if set.licence.is_empty() {
            "no licence said".to_string()
        } else {
            set.licence.clone()
        },
    ];
    if let Some(author) = set.author.as_deref().filter(|a| !a.is_empty()) {
        words.push(format!("by {author}"));
    }
    words.join(", ")
}

/// Under a perspective (J12) the cards without a tag of its group fade (`perspectiveFadedOf`).
pub fn perspective_faded_of(cards: &[ViewCard], perspective: Option<&TagGroup>) -> HashSet<String> {
    if perspective.is_none() {
        return HashSet::default();
    }
    cards
        .iter()
        .filter(|c| c.data.perspective.is_none() && c.data.shape.as_deref() != Some("stickyNote"))
        .map(|c| c.id.clone())
        .collect()
}

/// `tethersOfParts`: the lines from the view's sticky notes to what they are stuck on (J69).
pub(crate) fn tethers_of_parts(
    ws: &Workspace,
    input: &SceneInput,
    parts: &ViewParts,
) -> Vec<frames::Tether> {
    if input.reader.notes_hidden {
        return Vec::new();
    }
    tethers_of(ws, parts.view, &parts.boxes, &parts.lines, &input.routes)
}

/// `sceneOfView`: the view `view_id` of `ws` as the export draws it, `ws` with that view opened.
pub fn scene_of_view(ws: &Workspace, view_id: &str, input: &SceneInput) -> Applied<Scene> {
    Ok(scene_of_parts(
        ws,
        input,
        view_parts_of(ws, view_id, input)?,
    ))
}

/// `sceneOfParts`: the scene of a view from its parts: its cards, connectors, tethers and groups
/// in the parts' own order.
pub(crate) fn scene_of_parts(ws: &Workspace, input: &SceneInput, parts: ViewParts) -> Scene {
    scene_and_lines(ws, input, parts).0
}

/// The scene of a view from its parts, and its lines, which the scene has as connectors.
pub(crate) fn scene_and_lines(
    ws: &Workspace,
    input: &SceneInput,
    parts: ViewParts,
) -> (Scene, Vec<ViewLine>) {
    let view = parts.view;
    let faded = perspective_faded_of(&parts.cards, input.reader.perspective.as_ref());
    let mut connectors: Vec<SceneConnector> = parts
        .courses
        .iter()
        .map(|course| {
            let line = &course.line;
            let label = line.label.as_deref();
            let (path, label_at) =
                course_drawn(&course.points, course.corner, label, input.label_size);
            SceneConnector {
                id: Some(line.id.clone()),
                path,
                points: course.points.clone(),
                label: line.label.clone(),
                label_at: Some(label_at),
                to_frame: None,
                colour: line.colour.clone().filter(|c| !c.is_empty()),
                line: line.line.clone().filter(|l| !l.is_empty()),
                lifted: line.lifted.then_some(true),
                uml: line.uml.clone().filter(|u| !u.is_null()),
                sysml: line.sysml.clone().filter(|s| !s.is_null()),
            }
        })
        .collect();
    // A flow drawn as a sequence (J97): its steps from lifeline to lifeline, a reply dashed.
    for message in parts.sequence.iter().flat_map(|s| &s.messages) {
        let label = message.label_box;
        connectors.push(SceneConnector {
            id: None,
            path: format!(
                "M {} {} H {}",
                crate::js::number_string(message.x1),
                crate::js::number_string(message.y),
                crate::js::number_string(message.x2)
            ),
            points: vec![
                Point {
                    x: message.x1,
                    y: message.y,
                },
                Point {
                    x: message.x2,
                    y: message.y,
                },
            ],
            label: Some(message.label.clone()),
            label_at: Some(Point {
                x: label.x + label.width / 2.0,
                y: label.y + label.height / 2.0,
            }),
            to_frame: None,
            colour: None,
            line: message.reply.then(|| "dashed".to_string()),
            lifted: None,
            uml: None,
            sysml: None,
        });
    }
    // A sequence diagram's messages (J107): a reply and a create dashed; one to itself a loop.
    for message in parts.interaction.iter().flat_map(|l| &l.messages) {
        connectors.push(message_connector(
            interaction::message_points(message),
            &message.text,
            &message.kind,
            message.label_box,
        ));
    }
    // A timing diagram's messages (J115): at their times, from line to line; a reply and a create dashed.
    for message in parts.timing.iter().flat_map(|l| &l.messages) {
        connectors.push(message_connector(
            message.points.clone(),
            &message.text,
            &message.kind,
            message.label_box,
        ));
    }
    connectors.extend(parts.frame_lines.iter().map(frame_line_connector));
    let names: HashMap<&str, &str> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), o.name.as_str()))
        .collect();
    let left_off = view.left_off.as_ref().filter(|l| !l.is_empty()).map(|ids| {
        ids.iter()
            .map(|id| {
                names
                    .get(id.as_str())
                    .map_or_else(|| id.clone(), |n| (*n).to_string())
            })
            .collect()
    });
    let custom_icons = ws.icon_sets.as_ref().filter(|s| !s.is_empty()).map(|sets| {
        let mut icons = IndexMap::new();
        for set in sets {
            for (name, svg) in &set.icons {
                icons.insert(
                    format!("{}:{name}", set.prefix),
                    SceneIcon {
                        svg: svg.clone(),
                        credit: icon_set_in_words(set),
                    },
                );
            }
        }
        icons
    });
    let tethers = tethers_of_parts(ws, input, &parts)
        .into_iter()
        .map(|t| SceneTether {
            from: t.from,
            to: t.to,
        })
        .collect();
    let scene = Scene {
        title: diagram_title(ws, view),
        file: crate::sysml_layout::view_title(ws, view),
        cards: parts
            .cards
            .into_iter()
            .map(|card| SceneCard {
                x: card.position.x,
                y: card.position.y,
                width: card.width,
                height: card.height,
                faded: faded.contains(&card.id).then_some(true),
                id: card.id,
                data: card.data,
            })
            .collect(),
        left_off,
        custom_icons,
        connectors,
        tethers,
        lifelines: parts
            .interaction
            .as_ref()
            .map(|l| {
                l.lifelines
                    .iter()
                    .map(|l| SceneLifeline {
                        x: l.x,
                        top: l.top,
                        bottom: l.bottom,
                    })
                    .collect()
            })
            .or_else(|| {
                parts.sequence.as_ref().map(|s| {
                    s.lifelines
                        .iter()
                        .map(|l| SceneLifeline {
                            x: l.x,
                            top: l.top,
                            bottom: l.bottom,
                        })
                        .collect()
                })
            }),
        interaction: parts.interaction.map(|l| SceneInteraction {
            destroyed: l
                .lifelines
                .iter()
                .filter(|l| l.destroyed)
                .map(|l| Point {
                    x: l.x,
                    y: l.bottom,
                })
                .collect(),
            fragments: l.fragments,
            activations: l.activations,
            events: parts.events,
        }),
        timing: parts.timing.map(|l| SceneTiming {
            bands: l.bands,
            constraints: l.constraints,
            axis: l.axis,
        }),
        boundary: parts.frame,
        enclosing: parts.enclosure.map(SceneEnclosing::from),
        groups: parts.groups.into_iter().map(SceneGroup::from).collect(),
        key: scene_key(parts.key, &parts.lines, view),
        meanings: ws
            .key
            .as_ref()
            .map(|k| k.meanings.clone())
            .unwrap_or_default(),
    };
    (scene, parts.lines)
}

/// The path of a line through its points, and the middle of its label: where the engine found a place
/// for its `corner`, else on the line.
pub(crate) fn course_drawn(
    points: &[Point],
    corner: Option<Point>,
    label: Option<&str>,
    label_size: frames::LabelSize,
) -> (String, Point) {
    let path = route_path(points);
    let label_at = match (corner, label) {
        (Some(corner), Some(label)) if !label.is_empty() => {
            let size = label_size(label);
            Point {
                x: corner.x + size.width / 2.0,
                y: corner.y + size.height / 2.0,
            }
        }
        _ => Point {
            x: path.label_x,
            y: path.label_y,
        },
    };
    (path.path, label_at)
}

/// A line to the frame of the opened box as a connector.
pub(crate) fn frame_line_connector(line: &BoundaryLine) -> SceneConnector {
    SceneConnector {
        id: None,
        path: line.path.clone(),
        points: Vec::new(),
        label: (!line.label.is_empty()).then(|| line.label.clone()),
        label_at: Some(Point {
            x: line.label_x,
            y: line.label_y,
        }),
        to_frame: Some(true),
        colour: None,
        line: None,
        lifted: None,
        uml: None,
        sysml: None,
    }
}

impl From<GroupFrame> for SceneGroup {
    fn from(group: GroupFrame) -> SceneGroup {
        let Rect {
            x,
            y,
            width,
            height,
        } = group.rect;
        SceneGroup {
            name: group.name,
            group_type: group.group_type.filter(|t| !t.is_empty()),
            style: group.style,
            colour: group.colour,
            opacity: group.opacity,
            x,
            y,
            width,
            height,
        }
    }
}

impl From<frames::Enclosure> for SceneEnclosing {
    fn from(around: frames::Enclosure) -> SceneEnclosing {
        let Rect {
            x,
            y,
            width,
            height,
        } = around.rect;
        SceneEnclosing {
            name: around.name,
            kind: around.kind,
            tag: around.tag,
            x,
            y,
            width,
            height,
        }
    }
}

/// A message of a sequence or timing diagram as a connector: through its points, its label in the
/// middle of its box, a reply and a create dashed.
fn message_connector(
    points: Vec<Point>,
    text: &str,
    kind: &str,
    label: interaction::LaidBox,
) -> SceneConnector {
    let path = points
        .iter()
        .map(|p| {
            format!(
                "{} {}",
                crate::js::number_string(p.x),
                crate::js::number_string(p.y)
            )
        })
        .collect::<Vec<_>>()
        .join(" L ");
    SceneConnector {
        id: None,
        path: format!("M {path}"),
        points,
        label: Some(text.to_string()),
        label_at: Some(Point {
            x: label.x + label.width / 2.0,
            y: label.y + label.height / 2.0,
        }),
        to_frame: None,
        colour: None,
        line: matches!(kind, "reply" | "create").then(|| "dashed".to_string()),
        lifted: None,
        uml: None,
        sysml: None,
    }
}

/// The key as the scene gives it: no decisions (the picture draws no badges of them), and
/// relationships where a line is no UML relationship and the view no flow.
fn scene_key(mut key: Value, lines: &[ViewLine], view: &View) -> Value {
    if let Some(map) = key.as_object_mut() {
        map.shift_remove("decisions");
        map.insert(
            "relationships".into(),
            Value::Bool(lines.iter().any(|l| l.uml.is_none()) && view.flow.is_none()),
        );
    }
    key
}
