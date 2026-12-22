//! `import_sysml` (apps/web session/imports.ts, `bringSysml` and `bringDiagram`): a SysML v2 text,
//! or a folder's files as one model, brought onto the open view as one change: read
//! (`sysml_text::reading`), each view's boxes where the text's layout places them, the block of
//! cards right of those that are there, on the first free place.
//!
//! Where a text places more than one card of a view nowhere, the layout engine linked into the core
//! arranges them among themselves (`lib/sysmlPlaces.ts`); where it refuses, they stand in a grid.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use super::arrange::engine_arrange;
use super::blocks::{Card, Link, greatest, least, place_block};
use super::edit::room_of;
use super::schema::{Schema, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::boxes::{CARD, CARD_GAP, card_size};
use crate::frames::Rect;
use crate::js;
use crate::layout::Failed;
use crate::model::{ModelObject, Point, Size, Workspace};
use crate::sysml::{PORT_NAME_CHARACTER, port_name_outside, title};
use crate::sysml_text::reading::{File, Read, Refusal, read_files, read_text};
use crate::text::card::CardText;
use crate::text::{Measure, Role};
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
    let event = change(read, &opened.workspace, &view.id, &staying, measure)?;
    let Some(event) = event else {
        return Ok(Value::Null);
    };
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
/// that stand on it in the way. None where a text has no width yet: the engine is asked once, with
/// every card as large as it is.
fn change(
    read: Read,
    ws: &Workspace,
    view: &str,
    staying: &[Rect],
    measure: &Measure,
) -> Result<Option<Value>, Fault> {
    let mut diagram = read.diagram;
    let elements = elements_of(&diagram, measure)?;
    if !measure.needs().is_empty() {
        return Ok(None);
    }
    let relationships = diagram.get("relationships").and_then(Value::as_array);
    let lines: Vec<(String, String)> = (relationships.into_iter().flatten())
        .filter_map(|line| {
            let end = |key: &str| line.get(key)?.as_str().map(str::to_string);
            Some((end("from")?, end("to")?))
        })
        .collect();
    let lines: Vec<(&str, &str)> = (lines.iter())
        .map(|(from, to)| (from.as_str(), to.as_str()))
        .collect();
    let given = Value::Object(read.places);
    let all: Vec<&Element> = elements.iter().collect();
    let places = sysml_places(&all, &rects(Some(&given)), true, &lines)?;
    // `sysmlViewPlaces`: SysML's views, the boxes each exposes placed on it the same way.
    let views = diagram.get_mut("sysmlViews").and_then(Value::as_array_mut);
    for one in views.into_iter().flatten() {
        let exposes = one.get("exposes").and_then(Value::as_array);
        let shown: Vec<&Element> = (exposes.into_iter().flatten())
            .filter_map(|id| elements.iter().find(|one| *id == *one.object.id))
            .collect();
        let placed = sysml_places(&shown, &rects(one.get("places")), false, &lines)?;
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
    let alone = || lines_of(ws, view, &diagram, measure);
    let cards = on_the_view(&elements, &top, staying, measure, alone)?;
    if !measure.needs().is_empty() {
        return Ok(None);
    }
    let mut event = json!({
        "type": "diagramImported",
        "view": view,
        "diagram": diagram,
        "places": cards,
    });
    if !inside.is_empty() {
        event["inside"] = Value::Object(inside);
    }
    Ok(Some(event))
}

/// The lines between the elements of the diagram as the view will draw them, each with the size of
/// its label (`importedLines`).
fn lines_of(
    ws: &Workspace,
    view: &str,
    diagram: &Value,
    measure: &Measure,
) -> Result<Vec<Link>, Fault> {
    let lines = crate::imported::imported_lines(ws, view, diagram)?;
    let size = |label: &String| crate::scene::label_box(measure.width(Role::Label, label));
    Ok((lines.into_iter())
        .map(|(from, to, label)| Link {
            from,
            to,
            label: label.as_ref().map(size),
        })
        .collect())
}

/// Where the first card of a view stands when the text places none of it (`START`).
const START: Point = Point { x: 40.0, y: 40.0 };
/// `SYSML_PORTS_TOP` and `PORT_STEP`: what a card needs over its ports and for two of them.
const PORTS_TOP: f64 = 72.0;
const PORT_STEP: f64 = 36.0;
/// From a card's border to the far end of a port's name outside it: half the port, the gap, the
/// padding (sysmlPlaces.ts `NAME_OFF`).
const NAME_OFF: f64 = 12.0 + 3.0 + 4.0;

/// `sysmlPlaces`: the place and size of every box that is no port, view by view: of the top of the
/// text, then (`nested`) of each box that holds others; a port only where the text places it.
fn sysml_places(
    elements: &[&Element],
    given: &HashMap<&str, Rect>,
    nested: bool,
    lines: &[(&str, &str)],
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
                let laid = arranged(elements, &rest, &levels, nested, lines)?;
                let left = least(laid.iter().map(|card| card.at.x));
                let top = least(laid.iter().map(|card| card.at.y));
                for (card, (_, size)) in laid.into_iter().zip(&rest) {
                    let at = Rect {
                        x: card.at.x - left + start.x,
                        y: card.at.y - top + start.y,
                        width: card.at.width.max(size.width),
                        height: card.at.height.max(size.height),
                    };
                    places.push((card.id, at));
                }
            }
        }
    }
    Ok(places)
}

/// The cards of a view the text places nowhere, arranged among themselves with the lines between
/// them and between what is in them, each with room at its sides for its ports' names outside it.
fn arranged(
    elements: &[&Element],
    rest: &[(String, Size)],
    levels: &HashMap<Option<&str>, Vec<&Element>>,
    nested: bool,
    lines: &[(&str, &str)],
) -> Result<Vec<Card>, Fault> {
    // `onLevel`: the card of this view a box stands in, itself or one around it.
    let on_level = |id: &str| {
        let mut at = elements.iter().find(|one| one.object.id == id);
        loop {
            let one = at?;
            if rest.iter().any(|(card, _)| *card == one.object.id) {
                return Some(one.object.id.clone());
            }
            let holder = one.object.parent.as_deref().filter(|_| nested)?;
            at = elements.iter().find(|one| one.object.id == holder);
        }
    };
    let mut links: Vec<Link> = Vec::new();
    for (from, to) in lines {
        let (Some(from), Some(to)) = (on_level(from), on_level(to)) else {
            continue;
        };
        let link = Link {
            from,
            to,
            label: None,
        };
        if link.from != link.to && !links.contains(&link) {
            links.push(link);
        }
    }
    // `namesRoom`: the room beside a card for the longest name of its ports.
    let aside = |id: &str| {
        let element = elements.iter().find(|one| one.object.id == id);
        let ports = levels.get(&Some(id)).into_iter().flatten();
        let names = ports
            .filter(|one| one.is_port() && port_name_outside(&one.object))
            .map(|one| js::length(&title(&one.object.name, one.object.sysml.as_ref())));
        match names.max() {
            Some(longest) if longest > 0 && element.is_some_and(|e| e.object.sysml.is_some()) => {
                (longest as f64 * PORT_NAME_CHARACTER).ceil() + NAME_OFF
            }
            _ => 0.0,
        }
    };
    let widened: Vec<Card> = (rest.iter())
        .map(|(id, size)| Card {
            id: id.clone(),
            at: Rect {
                x: 0.0,
                y: 0.0,
                width: size.width + 2.0 * aside(id),
                height: size.height,
            },
        })
        .collect();
    let laid = by_the_engine(widened, &links)?;
    Ok((laid.into_iter())
        .map(|card| {
            let aside = aside(&card.id);
            Card {
                at: Rect {
                    x: card.at.x + aside,
                    width: card.at.width - 2.0 * aside,
                    ..card.at
                },
                id: card.id,
            }
        })
        .collect())
}

/// Cards arranged by the layout engine, four in a row where it refuses: the text still comes in.
fn by_the_engine(cards: Vec<Card>, links: &[Link]) -> Result<Vec<Card>, Fault> {
    match engine_arrange(&cards, links, false) {
        Ok(laid) => Ok(laid),
        Err(Failed::Beyond(why)) => Err(Fault::Unported(why)),
        Err(Failed::Said(_)) => Ok((cards.into_iter().enumerate())
            .map(|(i, card)| {
                let at = in_the_grid(i);
                Card {
                    at: rect(at, card.at.size()),
                    id: card.id,
                }
            })
            .collect()),
    }
}

/// Where the `i`th card stands that nothing arranges.
fn in_the_grid(i: usize) -> Point {
    Point {
        x: (i % 4) as f64 * (CARD.width + 100.0),
        y: (i / 4) as f64 * (CARD.height + 60.0),
    }
}

/// `bringDiagram` from the places of the top cards on: spread until none lies on another, right of
/// the cards that stand there, on the first free place; the event's `places`.
fn on_the_view(
    elements: &[Element],
    top: &[(&Element, Rect)],
    staying: &[Rect],
    measure: &Measure,
    lines: impl FnOnce() -> Result<Vec<Link>, Fault>,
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
        // Ports alone: arranged as any diagram without a layout, each as large as a card.
        let mut alone: Vec<Card> = (loose.iter().enumerate())
            .map(|(i, one)| Card {
                id: one.object.id.clone(),
                at: rect(in_the_grid(i), CARD),
            })
            .collect();
        if alone.len() > 1 {
            let mut links: Vec<Link> = Vec::new();
            for link in lines()? {
                let here = |id: &str| alone.iter().any(|card| card.id == id);
                let same = |one: &Link| one.from == link.from && one.to == link.to;
                if here(&link.from)
                    && here(&link.to)
                    && link.from != link.to
                    && !links.iter().any(same)
                {
                    links.push(link);
                }
            }
            alone = by_the_engine(alone, &links)?;
        }
        laid.extend(
            (loose.iter().zip(alone))
                .map(|(one, card)| (one.object.id.as_str(), rect(card.at.at(), CARD), false)),
        );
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
    let by = place_block(&block, staying).unwrap_or_default();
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

#[cfg(test)]
mod tests {
    use super::*;

    /// The engine is not known to refuse cards of whole sizes, which a text's are: so it is asked here.
    #[test]
    fn cards_the_engine_refuses_stand_four_in_a_row() {
        let card = |id: &str, width: f64, height: f64| Card {
            id: id.into(),
            at: rect(Point { x: 7.0, y: 9.0 }, Size { width, height }),
        };
        let mut cards = vec![
            card("a", 240.0, 234.8),
            card("b", 260.0, 141.7),
            card("c", 260.0, 179.1),
        ];
        let link = |from: &str, to: &str| Link {
            from: from.into(),
            to: to.into(),
            label: None,
        };
        let links = [link("a", "c")];
        assert!(matches!(
            engine_arrange(&cards, &links, false),
            Err(Failed::Said(why)) if why == "no seed keeps every two cards 20 apart"
        ));
        let places = |cards: Vec<Card>| -> Vec<(String, f64, f64, f64)> {
            (by_the_engine(cards, &links)
                .unwrap_or_else(|_| panic!("placed"))
                .into_iter())
            .map(|card| (card.id, card.at.x, card.at.y, card.at.height))
            .collect()
        };
        assert_eq!(
            places(cards.clone()),
            [
                ("a".to_string(), 0.0, 0.0, 234.8),
                ("b".to_string(), 320.0, 0.0, 141.7),
                ("c".to_string(), 640.0, 0.0, 179.1),
            ]
        );
        assert_eq!(in_the_grid(3), Point { x: 960.0, y: 0.0 });
        assert_eq!(in_the_grid(4), Point { x: 0.0, y: 180.0 });
        // One beyond what the engine is asked is not guessed.
        cards[0].at.x = 2e7;
        assert!(matches!(
            by_the_engine(cards, &links),
            Err(Fault::Unported(_))
        ));
    }
}
