//! `import_sysml` (apps/web session/imports.ts, `bringSysml` and `bringDiagram`): a SysML v2 text,
//! or a folder's files as one model, brought onto the open view as one change (`bring_diagram.rs`):
//! read (`sysml_text::reading`), each view's boxes where the text's layout places them.
//!
//! Where a text places more than one card of a view nowhere, the layout engine linked into the core
//! arranges them among themselves (`lib/sysmlPlaces.ts`); where it refuses, they stand in a grid.

use std::collections::HashMap;

use serde_json::{Value, json};

use super::blocks::{Card, Link, greatest, least};
use super::bring_diagram::{
    Element, Place, Places, START, bring_diagram, by_the_engine, elements_of, rect,
};
use super::edit::room_of;
use super::schema::{Schema, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::boxes::CARD_GAP;
use crate::frames::Rect;
use crate::js;
use crate::model::{Point, Size};
use crate::sysml::{PORT_NAME_CHARACTER, port_name_outside, title};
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
    let before = opened.workspace.model.objects.len();
    let Some((diagram, top, inside)) = placed(read, measure)? else {
        return Ok(Value::Null);
    };
    if !bring_diagram(session, measure, at, diagram, top, inside)? {
        return Ok(Value::Null);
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

/// An element of the diagram read, with the room its card needs.
struct Roomy {
    element: Element,
    room: Size,
}

impl Roomy {
    fn id(&self) -> &str {
        &self.element.object.id
    }

    fn parent(&self) -> Option<&str> {
        self.element.object.parent.as_deref()
    }

    fn is_port(&self) -> bool {
        uml::is_port(Some(&self.element.object))
    }
}

fn roomy(diagram: &Value, measure: &Measure) -> Result<Vec<Roomy>, Fault> {
    let mut found = Vec::new();
    for element in elements_of(diagram)? {
        let object = &element.object;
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
        found.push(Roomy { element, room });
    }
    Ok(found)
}

/// `bringSysml`: the diagram read, its views' boxes placed on them, and where the boxes at the top
/// go and those in others. None where a text has no width yet: the engine is asked once, with
/// every card as large as it is.
fn placed(read: Read, measure: &Measure) -> Result<Option<(Value, Places, Places)>, Fault> {
    let mut diagram = read.diagram;
    let elements = roomy(&diagram, measure)?;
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
    let all: Vec<&Roomy> = elements.iter().collect();
    let places = sysml_places(&all, &rects(Some(&given)), true, &lines)?;
    // `sysmlViewPlaces`: SysML's views, the boxes each exposes placed on it the same way.
    let views = diagram.get_mut("sysmlViews").and_then(Value::as_array_mut);
    for one in views.into_iter().flatten() {
        let exposes = one.get("exposes").and_then(Value::as_array);
        let shown: Vec<&Roomy> = (exposes.into_iter().flatten())
            .filter_map(|id| elements.iter().find(|one| *id == *one.id()))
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
    let on_top = |id: &str| {
        let element = elements.iter().find(|one| one.id() == id);
        element.is_some_and(|one| one.parent().is_none())
    };
    let (top, inside) = (places.iter())
        .map(|(id, place)| (id.clone(), Place::sized(place)))
        .partition(|(id, _)| on_top(id));
    Ok(Some((diagram, top, inside)))
}

/// `SYSML_PORTS_TOP` and `PORT_STEP`: what a card needs over its ports and for two of them.
const PORTS_TOP: f64 = 72.0;
const PORT_STEP: f64 = 36.0;
/// From a card's border to the far end of a port's name outside it: half the port, the gap, the
/// padding (sysmlPlaces.ts `NAME_OFF`).
const NAME_OFF: f64 = 12.0 + 3.0 + 4.0;

/// `sysmlPlaces`: the place and size of every box that is no port, view by view: of the top of the
/// text, then (`nested`) of each box that holds others; a port only where the text places it.
fn sysml_places(
    elements: &[&Roomy],
    given: &HashMap<&str, Rect>,
    nested: bool,
    lines: &[(&str, &str)],
) -> Result<Vec<(String, Rect)>, Fault> {
    // On a view of the text each box it exposes is a card of its own, in no other.
    let mut levels: HashMap<Option<&str>, Vec<&Roomy>> = HashMap::new();
    for element in elements {
        let holder = element.parent().filter(|_| nested);
        levels.entry(holder).or_default().push(element);
    }
    let holders = elements.iter().map(|one| Some(one.id()));
    let mut places: Vec<(String, Rect)> = Vec::new();
    for holder in std::iter::once(None).chain(holders.filter(|_| nested)) {
        let Some(level) = levels.get(&holder) else {
            continue;
        };
        for port in level.iter().filter(|one| one.is_port()) {
            if let Some(place) = given.get(port.id()) {
                places.push((port.element.object.id.clone(), *place));
            }
        }
        // As large as each card needs at least, and as tall as its ports do on its sides.
        let size_of = |element: &Roomy| {
            let inside = levels.get(&Some(element.id()));
            let ports = inside.into_iter().flatten().filter(|one| {
                element.element.object.sysml.is_some()
                    && one.is_port()
                    && port_name_outside(&one.element.object)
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
            match given.get(element.id()) {
                Some(place) => placed.push((
                    element.element.object.id.clone(),
                    Rect {
                        width: place.width.max(size.width),
                        height: place.height.max(size.height),
                        ..*place
                    },
                )),
                None => rest.push((element.element.object.id.clone(), size)),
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
    elements: &[&Roomy],
    rest: &[(String, Size)],
    levels: &HashMap<Option<&str>, Vec<&Roomy>>,
    nested: bool,
    lines: &[(&str, &str)],
) -> Result<Vec<Card>, Fault> {
    // `onLevel`: the card of this view a box stands in, itself or one around it.
    let on_level = |id: &str| {
        let mut at = elements.iter().find(|one| one.id() == id);
        loop {
            let one = at?;
            if rest.iter().any(|(card, _)| *card == one.element.object.id) {
                return Some(one.element.object.id.clone());
            }
            let holder = one.parent().filter(|_| nested)?;
            at = elements.iter().find(|one| one.id() == holder);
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
        let element = elements.iter().find(|one| one.id() == id);
        let ports = levels.get(&Some(id)).into_iter().flatten();
        let names = ports
            .filter(|one| one.is_port() && port_name_outside(&one.element.object))
            .map(|one| {
                js::length(&title(
                    &one.element.object.name,
                    one.element.object.sysml.as_ref(),
                ))
            });
        match names.max() {
            Some(longest)
                if longest > 0 && element.is_some_and(|e| e.element.object.sysml.is_some()) =>
            {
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
