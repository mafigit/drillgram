//! `import_sysml` (apps/web session/imports.ts, `bringSysml` and `bringDiagram`): a SysML v2 text,
//! or a folder's files as one model, brought onto the open view as one change: read
//! (`sysml_text::reading`), each view's boxes where the text's layout places them, the block of
//! cards right of those that are there, on the first free place.
//!
//! Where a text places more than one card of a view nowhere, the reference asks the client's layout
//! engine where they go (`lib/sysmlPlaces.ts`), which is not the core's: it says so instead.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use super::edit::room_of;
use super::schema::{Schema, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::boxes::{CARD, CARD_GAP, card_size};
use crate::frames::Rect;
use crate::js;
use crate::model::{ModelObject, Point, Size};
use crate::sysml::port_name_outside;
use crate::sysml_text::reading::{File, Read, Refusal, read_files, read_text};
use crate::text::Measure;
use crate::text::card::CardText;
use crate::uml;

/// How long a text, or the files of a folder together, may be.
const MOST: usize = 2_000_000;

fn schema() -> Schema {
    let text = |min: Option<f64>, max: usize| Schema::Str {
        trim: false,
        min,
        max: Some(max as f64),
    };
    let files = Schema::Array {
        item: Box::new(object(vec![
            ("name", text(Some(1.0), 500)),
            ("text", text(None, MOST)),
        ])),
        min: Some(1.0),
        max: Some(2000.0),
        refines: Vec::new(),
    };
    Schema::Object {
        fields: vec![
            ("text", text(Some(1.0), MOST).optional()),
            ("files", files.optional()),
        ],
        refines: vec![
            (
                |a| a.get("text").is_none() != a.get("files").is_none(),
                "Supply either text or files.",
            ),
            (
                |a| {
                    let texts = fields(a, "text");
                    texts.into_iter().map(js::length).sum::<usize>() <= MOST
                },
                "The files hold more than 2,000,000 characters together.",
            ),
            (
                |a| {
                    let mut names = fields(a, "name");
                    let all = names.len();
                    names.sort_unstable();
                    names.dedup();
                    names.len() == all
                },
                "Name each file once.",
            ),
        ],
    }
}

/// A field of each of the files given.
fn fields<'v>(args: &'v Value, key: &str) -> Vec<&'v str> {
    let files = args.get("files").and_then(Value::as_array);
    let files = files.into_iter().flatten();
    files.filter_map(|file| file.get(key)?.as_str()).collect()
}

pub(crate) fn import_sysml(
    session: &mut Session,
    measure: &Measure,
    args: Option<&Value>,
    at: &str,
) -> Answered {
    let args = parse_args("import_sysml", &schema(), args)?;
    let opened = session.opened()?;
    let sources = opened.workspace.sysml_sources.as_deref();
    // The workspace's other texts: a filter of a view finds a name in them.
    let context: Vec<&str> = (sources.unwrap_or_default().iter())
        .filter_map(|source| source.get("text")?.as_str())
        .collect();
    let read = match args.get("files") {
        Some(files) => {
            let files: Vec<File> = serde_json::from_value(files.clone())
                .map_err(|_| Fault::Unported("files that are no names and texts".into()))?;
            read_files(&files, &context)
        }
        None => {
            let text = args.get("text").and_then(Value::as_str);
            read_text(text.unwrap_or_default(), &context)
        }
    };
    let read = read.map_err(|refusal| match refusal {
        Refusal::Words(words) => Fault::Refused(words),
        Refusal::Unported(why) => Fault::Unported(why.into()),
    })?;
    if opened.anew {
        // The reference compares the workspace before and after it lays the text out, and one that
        // opening the view completes is another object each time (a bug of it, kept as it is).
        return refused("The diagram changed meanwhile. Import it again.");
    }
    let kept = read.kept;
    let view = opened.view();
    let staying: Vec<Rect> = (view.positions.iter())
        .map(|(id, place)| rect(*place, card_size(view, id)))
        .collect();
    let event = change(read, &view.id, &staying, measure)?;
    let before = opened.workspace.model.objects.len();
    if !session.commit(&event, at)? {
        return refused(
            "Nothing of this diagram fits here: its containers or components need a system or container to live in. Open the diagram inside one, or frame them in the file.",
        );
    }
    let now = session.opened()?;
    let made = now.workspace.model.objects.iter().skip(before);
    let boxes: Vec<Value> = made
        .map(|one| {
            let mut said = json!({ "id": one.id, "name": one.name });
            if let Some(metaclass) = one.sysml.as_ref().and_then(|sysml| sysml.get("metaclass")) {
                said["metaclass"] = metaclass.clone();
            }
            if let Some(parent) = &one.parent {
                said["parent"] = json!(parent);
            }
            said
        })
        .collect();
    Ok(json!({ "view_id": now.view_id, "boxes": boxes, "kept": kept }))
}

fn rect(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

fn rect_json(rect: &Rect) -> Value {
    json!({ "x": rect.x, "y": rect.y, "width": rect.width, "height": rect.height })
}

/// The places of a record, by ids.
fn rects(value: Option<&Value>) -> HashMap<&str, Rect> {
    let number = |place: &Value, key: &str| place.get(key).and_then(Value::as_f64);
    let places = value.and_then(Value::as_object).into_iter().flatten();
    places
        .filter_map(|(id, place)| {
            Some((
                id.as_str(),
                Rect {
                    x: number(place, "x")?,
                    y: number(place, "y")?,
                    width: number(place, "width")?,
                    height: number(place, "height")?,
                },
            ))
        })
        .collect()
}

/// An element of the diagram read, as a box of the model, with the room its card needs.
struct Element {
    /// `inside`: its parent.
    object: ModelObject,
    room: Size,
}

impl Element {
    fn is_port(&self) -> bool {
        uml::is_port(Some(&self.object))
    }
}

fn elements_of(diagram: &Value, measure: &Measure) -> Result<Vec<Element>, Fault> {
    let elements = diagram.get("elements").and_then(Value::as_array);
    let mut found = Vec::new();
    for element in elements.into_iter().flatten() {
        let text = |key: &str| element.get(key)?.as_str().map(str::to_string);
        let object = ModelObject {
            id: text("id").unwrap_or_default(),
            kind: text("kind").unwrap_or_default(),
            name: text("name").unwrap_or_default(),
            description: text("description"),
            technology: text("technology"),
            external: (element.get("external") == Some(&Value::Bool(true))).then_some(true),
            shape: text("shape"),
            parent: text("inside"),
            sysml: element.get("sysml").cloned(),
            ..ModelObject::default()
        };
        // The records of the reference find what every object has by such an id.
        if js::inherited(&object.id) {
            let why = "a box named by its text as what every object has";
            return Err(Fault::Unported(why.into()));
        }
        let card = CardText {
            name: object.name.clone(),
            kind: object.kind.clone(),
            description: None,
            technology: None,
            external: None,
            icons: 0,
            shape: object.shape.clone(),
            columns: None,
            uml: None,
            sysml: object.sysml.clone(),
        };
        let room = room_of(measure, &card)?;
        found.push(Element { object, room });
    }
    Ok(found)
}

/// `bringSysml` and `bringDiagram`: the change that brings what was read onto a view, the cards
/// that stand on it in the way.
fn change(read: Read, view: &str, staying: &[Rect], measure: &Measure) -> Result<Value, Fault> {
    let mut diagram = read.diagram;
    let elements = elements_of(&diagram, measure)?;
    let given = Value::Object(read.places);
    let all: Vec<&Element> = elements.iter().collect();
    let places = sysml_places(&all, &rects(Some(&given)), true)?;
    // `sysmlViewPlaces`: SysML's views, the boxes each exposes placed on it the same way.
    let views = diagram.get_mut("sysmlViews").and_then(Value::as_array_mut);
    for one in views.into_iter().flatten() {
        let exposes = one.get("exposes").and_then(Value::as_array);
        let shown: Vec<&Element> = (exposes.into_iter().flatten())
            .filter_map(|id| elements.iter().find(|one| *id == *one.object.id))
            .collect();
        let placed = sysml_places(&shown, &rects(one.get("places")), false)?;
        let mut all = (one.get("places").and_then(Value::as_object).cloned()).unwrap_or_default();
        all.extend(
            placed
                .iter()
                .map(|(id, place)| (id.clone(), rect_json(place))),
        );
        one["places"] = Value::Object(all);
    }
    let (mut top, mut inside) = (Vec::new(), Map::new());
    for (id, place) in &places {
        let element = elements.iter().find(|one| one.object.id == *id);
        match element.filter(|one| one.object.parent.is_none()) {
            Some(element) => top.push((element, *place)),
            None => {
                inside.insert(id.clone(), rect_json(place));
            }
        }
    }
    let cards = on_the_view(&elements, &top, staying, measure)?;
    let mut event = json!({
        "type": "diagramImported",
        "view": view,
        "diagram": diagram,
        "places": cards,
    });
    if !inside.is_empty() {
        event["inside"] = Value::Object(inside);
    }
    Ok(event)
}

/// Where the first card of a view stands when the text places none of it (`START`).
const START: Point = Point { x: 40.0, y: 40.0 };
/// `SYSML_PORTS_TOP` and `PORT_STEP`: what a card needs over its ports and for two of them.
const PORTS_TOP: f64 = 72.0;
const PORT_STEP: f64 = 36.0;

/// `sysmlPlaces`: the place and size of every box that is no port, view by view: of the top of the
/// text, then (`nested`) of each box that holds others; a port only where the text places it.
fn sysml_places(
    elements: &[&Element],
    given: &HashMap<&str, Rect>,
    nested: bool,
) -> Result<Vec<(String, Rect)>, Fault> {
    // On a view of the text each box it exposes is a card of its own, in no other.
    let mut levels: HashMap<Option<&str>, Vec<&Element>> = HashMap::new();
    for element in elements {
        let holder = element.object.parent.as_deref().filter(|_| nested);
        levels.entry(holder).or_default().push(element);
    }
    let holders = elements.iter().map(|one| Some(one.object.id.as_str()));
    let mut places: Vec<(String, Rect)> = Vec::new();
    for holder in std::iter::once(None).chain(holders.filter(|_| nested)) {
        let Some(level) = levels.get(&holder) else {
            continue;
        };
        for port in level.iter().filter(|one| one.is_port()) {
            if let Some(place) = given.get(port.object.id.as_str()) {
                places.push((port.object.id.clone(), *place));
            }
        }
        // As large as each card needs at least, and as tall as its ports do on its sides.
        let size_of = |element: &Element| {
            let inside = levels.get(&Some(element.object.id.as_str()));
            let ports = inside.into_iter().flatten().filter(|one| {
                element.object.sysml.is_some() && one.is_port() && port_name_outside(&one.object)
            });
            let ports = ports.count() as f64;
            let least = if ports == 0.0 {
                0.0
            } else {
                PORTS_TOP + (ports / 2.0).ceil() * PORT_STEP
            };
            Size {
                width: element.room.width,
                height: element.room.height.max(least),
            }
        };
        let (mut placed, mut rest) = (Vec::new(), Vec::new());
        for element in level.iter().filter(|one| !one.is_port()) {
            let size = size_of(element);
            match given.get(element.object.id.as_str()) {
                Some(place) => placed.push((
                    element.object.id.clone(),
                    Rect {
                        width: place.width.max(size.width),
                        height: place.height.max(size.height),
                        ..*place
                    },
                )),
                None => rest.push((element.object.id.clone(), size)),
            }
        }
        // Beside the placed cards, to their right, level with the highest; else at the start.
        let start = if placed.is_empty() {
            START
        } else {
            Point {
                x: greatest(placed.iter().map(|(_, at)| at.x + at.width)) + 4.0 * CARD_GAP,
                y: least(placed.iter().map(|(_, at)| at.y)),
            }
        };
        places.append(&mut placed);
        match &rest[..] {
            [] => {}
            [(id, size)] => places.push((id.clone(), rect(start, *size))),
            _ => {
                return Err(Fault::Unported(
                    "a SysML text whose layout places more than one card of a view nowhere: the client's layout engine arranges them".into(),
                ));
            }
        }
    }
    Ok(places)
}

fn greatest(values: impl Iterator<Item = f64>) -> f64 {
    values.fold(f64::NEG_INFINITY, f64::max)
}

fn least(values: impl Iterator<Item = f64>) -> f64 {
    values.fold(f64::INFINITY, f64::min)
}

/// `bringDiagram` from the places of the top cards on: spread until none lies on another, right of
/// the cards that stand there, on the first free place; the event's `places`.
fn on_the_view(
    elements: &[Element],
    top: &[(&Element, Rect)],
    staying: &[Rect],
    measure: &Measure,
) -> Result<Value, Fault> {
    // `sizedByFile`: as large as its text needs without its SysML, unless it has a size of its own.
    let is_note = |one: &Element| one.object.shape.as_deref() == Some("stickyNote");
    let mut cards = Vec::new();
    for (element, place) in top {
        let object = &element.object;
        let sized = !is_note(element) && uml::own_size_of(Some(object)).is_none();
        let mut place = *place;
        if sized {
            let card = CardText {
                name: object.name.clone(),
                kind: object.kind.clone(),
                description: object.description.clone(),
                technology: object.technology.clone(),
                external: object.external,
                icons: 0,
                shape: object.shape.clone(),
                columns: None,
                uml: None,
                sysml: None,
            };
            let room = room_of(measure, &card)?;
            let size = Size {
                width: place.width.max(room.width),
                height: place.height.max(room.height),
            };
            // A text on its own grows round its middle, so its words stay where they were.
            if object.shape.as_deref() == Some("text") {
                place.x -= (size.width - place.width) / 2.0;
                place.y -= (size.height - place.height) / 2.0;
            }
            place = rect(
                Point {
                    x: place.x,
                    y: place.y,
                },
                size,
            );
        }
        cards.push((element, place, sized));
    }
    // The ports at the top of the text that it places nowhere.
    let placed = |id: &str| cards.iter().any(|(one, ..)| one.object.id == id);
    let loose: Vec<&Element> = (elements.iter())
        .filter(|one| one.object.parent.is_none() && !placed(&one.object.id))
        .collect();
    if loose.iter().any(|one| is_note(one)) {
        return Err(Fault::Unported("a port drawn as a sticky note".into()));
    }
    let mut laid: Vec<(&str, Rect, bool)> = Vec::new();
    if cards.is_empty() {
        if loose.len() > 1 {
            return Err(Fault::Unported(
                "a SysML text of ports alone, which it places nowhere: the client's layout engine arranges them".into(),
            ));
        }
        let alone = loose.iter().map(|one| one.object.id.as_str());
        laid.extend(alone.map(|id| (id, rect(Point { x: 0.0, y: 0.0 }, CARD), false)));
    } else {
        // `laidOut`: a quarter wider at a time, four times as wide at most.
        let stuck = |one: &Element| is_note(one);
        let spread: Vec<Rect> = (cards.iter())
            .filter(|(one, ..)| !stuck(one))
            .map(|(_, place, _)| *place)
            .collect();
        let mut k = 1.0;
        while k < 4.0 && !are_clear(&spread, k) {
            k += 0.25;
        }
        laid.extend(cards.iter().map(|(one, place, sized)| {
            let at = Point {
                x: place.x * k,
                y: place.y * k,
            };
            let size = Size {
                width: place.width,
                height: place.height,
            };
            (one.object.id.as_str(), rect(at, size), *sized)
        }));
        let left = least(laid.iter().map(|(_, at, _)| at.x));
        let under = greatest(laid.iter().map(|(_, at, _)| at.y + at.height)) + 2.0 * CARD_GAP;
        laid.extend(loose.iter().enumerate().map(|(i, one)| {
            let at = Point {
                x: left + i as f64 * (CARD.width + CARD_GAP),
                y: under,
            };
            (one.object.id.as_str(), rect(at, CARD), false)
        }));
    }
    let (left, highest) = if laid.is_empty() {
        (0.0, 0.0)
    } else {
        (
            least(laid.iter().map(|(_, at, _)| at.x)),
            least(laid.iter().map(|(_, at, _)| at.y)),
        )
    };
    let start = if staying.is_empty() {
        START
    } else {
        Point {
            x: greatest(staying.iter().map(|at| at.x + at.width)) + 4.0 * CARD_GAP,
            y: least(staying.iter().map(|at| at.y)),
        }
    };
    for (_, at, _) in &mut laid {
        at.x = at.x - left + start.x;
        at.y = at.y - highest + start.y;
    }
    let block: Vec<Rect> = laid.iter().map(|(_, at, _)| *at).collect();
    let by = place_block(&block, staying);
    let mut places = Map::new();
    for (id, at, sized) in laid {
        let mut place = json!({ "x": at.x + by.x, "y": at.y + by.y });
        // A card the text gives a size keeps it.
        if sized {
            place["width"] = json!(at.width);
            place["height"] = json!(at.height);
        }
        places.insert(id.to_string(), place);
    }
    Ok(Value::Object(places))
}

/// `clear` of `laidOut`: whether no card lies on another, or closer than the gap, `k` times as far
/// apart.
fn are_clear(cards: &[Rect], k: f64) -> bool {
    let mut cards = cards.to_vec();
    cards.sort_by(|a, b| a.x.total_cmp(&b.x));
    cards.iter().enumerate().all(|(i, a)| {
        cards[i + 1..]
            .iter()
            .take_while(|b| (b.x - a.x) * k < a.width + CARD_GAP)
            .all(|b| {
                let down = (b.y - a.y) * k;
                !(down < a.height + CARD_GAP && -down < b.height + CARD_GAP)
            })
    })
}

/// `placeBlock`: how far to move cards, all by the same, so that each keeps the gap to every other:
/// the nearest place of the first ring of the grid that has one; nothing where none has.
fn place_block(block: &[Rect], others: &[Rect]) -> Point {
    const GRID: f64 = 20.0;
    const REACH: i64 = 200;
    let apart = |a: &Rect, b: &Rect, by: Point| {
        let (x, y) = (a.x + by.x, a.y + by.y);
        x >= b.x + b.width + CARD_GAP
            || x + a.width + CARD_GAP <= b.x
            || y >= b.y + b.height + CARD_GAP
            || y + a.height + CARD_GAP <= b.y
    };
    let free =
        |by: &Point| (block.iter()).all(|card| others.iter().all(|other| apart(card, other, *by)));
    for ring in 0..=REACH {
        let mut steps: Vec<(i64, i64)> = Vec::new();
        for i in -ring..=ring {
            steps.extend([(i, -ring), (i, ring)]);
            if i.abs() < ring {
                steps.extend([(-ring, i), (ring, i)]);
            }
        }
        steps.sort_by_key(|(x, y)| (x * x + y * y, *y, *x));
        let places = steps.into_iter().map(|(x, y)| Point {
            x: x as f64 * GRID,
            y: y as f64 * GRID,
        });
        if let Some(found) = places.into_iter().find(free) {
            return found;
        }
    }
    Point { x: 0.0, y: 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A block that starts right of every card there is free where it is, so no import moves one:
    /// the rings are held against what blockPlace.ts answers to the same cards.
    #[test]
    fn a_block_moves_to_the_place_the_reference_finds() {
        type Cards = Vec<[f64; 4]>;
        let cases: Vec<(Cards, Cards, (f64, f64))> = vec![
            (
                vec![[0.0, 0.0, 100.0, 60.0]],
                vec![[0.0, 0.0, 100.0, 60.0]],
                (0.0, -80.0),
            ),
            (
                vec![[227.0, 186.0, 86.0, 85.0], [178.0, 100.0, 92.0, 87.0]],
                vec![[179.0, 98.0, 134.0, 46.0], [183.0, 275.0, 55.0, 52.0]],
                (80.0, 80.0),
            ),
            (
                vec![[128.0, 150.0, 109.0, 41.0], [285.0, 1.0, 45.0, 116.0]],
                vec![
                    [190.0, 199.0, 144.0, 61.0],
                    [107.0, 249.0, 72.0, 104.0],
                    [178.0, 23.0, 156.0, 98.0],
                ],
                (-80.0, -120.0),
            ),
            (
                vec![[209.0, 151.0, 127.0, 103.0], [258.0, 307.0, 125.0, 40.0]],
                vec![[136.0, 217.0, 149.0, 126.0], [123.0, 272.0, 132.0, 81.0]],
                (60.0, -60.0),
            ),
            (
                vec![[192.0, 178.0, 153.0, 91.0], [61.0, 37.0, 47.0, 120.0]],
                vec![
                    [94.0, 29.0, 89.0, 85.0],
                    [316.0, 217.0, 48.0, 71.0],
                    [248.0, 75.0, 126.0, 101.0],
                ],
                (-60.0, 20.0),
            ),
            (
                vec![[84.0, 151.0, 104.0, 110.0], [146.0, 137.0, 141.0, 61.0]],
                vec![[205.0, 52.0, 117.0, 59.0], [72.0, 201.0, 122.0, 57.0]],
                (-120.0, -80.0),
            ),
            (
                vec![[88.0, 207.0, 101.0, 79.0], [223.0, 197.0, 153.0, 111.0]],
                vec![[419.0, 180.0, 124.0, 96.0], [151.0, 156.0, 53.0, 125.0]],
                (20.0, 100.0),
            ),
            (
                vec![[229.0, 244.0, 67.0, 84.0]],
                vec![
                    [226.0, 136.0, 91.0, 120.0],
                    [11.0, 35.0, 120.0, 123.0],
                    [239.0, 338.0, 112.0, 101.0],
                ],
                (-80.0, 40.0),
            ),
            (
                vec![[104.0, 138.0, 139.0, 105.0], [274.0, 179.0, 110.0, 122.0]],
                vec![
                    [221.0, 25.0, 77.0, 73.0],
                    [229.0, 266.0, 126.0, 44.0],
                    [337.0, 369.0, 157.0, 56.0],
                ],
                (-60.0, -60.0),
            ),
        ];
        let rects = |cards: &Cards| -> Vec<Rect> {
            let of = |[x, y, width, height]: &[f64; 4]| {
                rect(
                    Point { x: *x, y: *y },
                    Size {
                        width: *width,
                        height: *height,
                    },
                )
            };
            cards.iter().map(of).collect()
        };
        for (block, others, expected) in &cases {
            let by = place_block(&rects(block), &rects(others));
            assert_eq!((by.x, by.y), *expected, "{block:?} beside {others:?}");
        }
    }
}
