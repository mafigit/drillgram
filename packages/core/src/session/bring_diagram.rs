//! A diagram brought onto the open view as one change (apps/web session/imports.ts,
//! `bringDiagram`): what the tools `import_diagram` and `import_sysml` end in. Its cards go where
//! the file has them, or are laid out by the layout engine linked into the core, as one block right
//! of the cards that are there, on the first free place; its sticky notes on their cards or under
//! the block; a drawing as it is drawn. An interaction goes into the drawing of one that is open, or
//! is a view of its own, which opens.
//!
//! Whether a card's text shows whole in a size the file gives is asked as a session with no page
//! asks it (`fitsInRoom`: when the room it needs fits in that size), so a card is never smaller
//! than that room; the page lays the text out in the size itself (`cardFits`).

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use super::blocks::{Card, Link, clear_of_cards, greatest, least, place_block};
use super::{Fault, Session, refused};
use crate::boxes::{CARD, CARD_GAP, STICKY_NOTE, card_size};
use crate::frames::Rect;
use crate::js;
use crate::layout::Failed;
use crate::model::{ModelObject, Point, Size};
use crate::overview::interaction_notation;
use crate::text::card::CardText;
use crate::text::{Measure, Role};
use crate::uml;

/// Where the first card of a view stands: of an empty one, and of one inside a box (`START`).
pub(super) const START: Point = Point { x: 40.0, y: 40.0 };

/// Where a file has a box, and how large where it says so (`Point & Partial<Size>`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Place {
    pub at: Point,
    pub width: Option<f64>,
    pub height: Option<f64>,
}

impl Place {
    /// `{x, y, width?, height?}`; none for what has no place.
    fn of(value: &Value) -> Option<Place> {
        let number = |key: &str| value.get(key).and_then(Value::as_f64);
        Some(Place {
            at: Point {
                x: number("x")?,
                y: number("y")?,
            },
            width: number("width"),
            height: number("height"),
        })
    }

    pub(super) fn sized(at: &Rect) -> Place {
        Place {
            at: at.at(),
            width: Some(at.width),
            height: Some(at.height),
        }
    }

    fn size(&self) -> Option<Size> {
        Some(Size {
            width: self.width?,
            height: self.height?,
        })
    }

    pub(super) fn json(&self) -> Value {
        let mut said = json!({ "x": self.at.x, "y": self.at.y });
        for (key, value) in [("width", self.width), ("height", self.height)] {
            if let Some(value) = value {
                said[key] = json!(value);
            }
        }
        said
    }
}

/// Places by the ids of the file's boxes, in the order the change says them in.
pub(super) type Places = IndexMap<String, Place>;

/// The places a reader answers.
pub(super) fn places_of(value: Option<&Value>) -> Places {
    let places = value.and_then(Value::as_object).into_iter().flatten();
    places
        .filter_map(|(id, place)| Some((id.clone(), Place::of(place)?)))
        .collect()
}

/// A box of the file: as one of the model, `inside` its parent, and what a card has besides.
pub(super) struct Element {
    pub object: ModelObject,
    columns: Option<Value>,
    attached_to: Option<String>,
    /// Kept as drawn (J181).
    drawn: bool,
}

impl Element {
    fn is_port(&self) -> bool {
        uml::is_port(Some(&self.object))
    }

    fn is_note(&self) -> bool {
        self.object.shape.as_deref() == Some("stickyNote")
    }

    /// The text its card says, as an import measures it: without its SysML.
    fn text(&self) -> CardText {
        let object = &self.object;
        CardText {
            name: object.name.clone(),
            kind: object.kind.clone(),
            description: object.description.clone(),
            technology: object.technology.clone(),
            external: object.external,
            icons: 0,
            shape: object.shape.clone(),
            columns: self.columns.clone(),
            uml: object.uml.clone(),
            sysml: None,
        }
    }
}

/// The records of the reference find what every object of JavaScript has by an id like `toString`:
/// by one of the file's, and by that a box gets which is named so, on every view then.
fn none_inherited(diagram: &Value) -> Result<(), Fault> {
    let list = |of: &'static str| diagram.get(of).and_then(Value::as_array);
    let referred = diagram.get("referred").and_then(Value::as_object);
    let boxes = (referred.into_iter().flatten())
        .filter_map(|(_, one)| one.get("boxes")?.as_array())
        .flatten();
    let all = (list("elements").into_iter().flatten())
        .chain(diagram.get("boundary"))
        .chain(boxes);
    for one in all {
        let said = |key: &str| one.get(key).and_then(Value::as_str).unwrap_or_default();
        let made: String = (said("name").chars())
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
            .collect();
        if js::inherited(said("id")) || js::inherited(&made) {
            let why = "a box named by its text as what every object has";
            return Err(Fault::Unported(why.into()));
        }
    }
    Ok(())
}

/// The boxes of a diagram read.
pub(super) fn elements_of(diagram: &Value) -> Result<Vec<Element>, Fault> {
    none_inherited(diagram)?;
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
            uml: element.get("uml").cloned(),
            sysml: element.get("sysml").cloned(),
            ..ModelObject::default()
        };
        found.push(Element {
            object,
            columns: element.get("columns").cloned(),
            attached_to: text("attachedTo"),
            drawn: element.get("svg").is_some(),
        });
    }
    Ok(found)
}

/// `placesInside`: where the boxes inside others go, from where the file has them: on the view
/// inside the box each stands in, as they stand to each other, the first from the start of it.
pub(super) fn places_inside(elements: &[Element], boxes: &Places) -> Places {
    let mut holders: IndexMap<&str, Vec<(&str, Place)>> = IndexMap::new();
    for element in elements {
        let id = element.object.id.as_str();
        if let (Some(holder), Some(place)) = (&element.object.parent, boxes.get(id)) {
            holders.entry(holder).or_default().push((id, *place));
        }
    }
    let mut inside = Places::new();
    for held in holders.into_values() {
        let left = least(held.iter().map(|(_, place)| place.at.x));
        let top = least(held.iter().map(|(_, place)| place.at.y));
        for (id, place) in held {
            let at = Point {
                x: place.at.x - left + START.x,
                y: place.at.y - top + START.y,
            };
            inside.insert(id.to_string(), Place { at, ..place });
        }
    }
    inside
}

/// Places as an event says them.
pub(super) fn places_json(places: &Places) -> Map<String, Value> {
    (places.iter())
        .map(|(id, place)| (id.clone(), place.json()))
        .collect()
}

/// `sizedByFile`: the places a file gives its cards, each as large as it says and never smaller
/// than its text needs, and the cards whose size it gives, which keep it. One that has a size of
/// its own keeps that.
pub(super) fn sized_by_file<'e>(
    elements: impl Iterator<Item = &'e Element>,
    given: &Places,
    measure: &Measure,
) -> Result<(Places, HashSet<String>), Fault> {
    let (mut places, mut kept) = (given.clone(), HashSet::new());
    for element in elements {
        let object = &element.object;
        let Some(place) = given.get(&object.id) else {
            continue;
        };
        let Some(said) = place.size() else {
            continue;
        };
        if uml::own_size_of(Some(object)).is_some() {
            continue;
        }
        kept.insert(object.id.clone());
        // As large as its figures, which have no text of ours to make room for.
        if element.drawn {
            continue;
        }
        let room = super::edit::room_of(measure, &element.text())?;
        let size = Size {
            width: said.width.max(room.width),
            height: said.height.max(room.height),
        };
        let mut at = place.at;
        // A text on its own grows round its middle, so its words stay where they were drawn.
        if object.shape.as_deref() == Some("text") {
            at.x -= (size.width - said.width) / 2.0;
            at.y -= (size.height - said.height) / 2.0;
        }
        places.insert(
            object.id.clone(),
            Place {
                at,
                width: Some(size.width),
                height: Some(size.height),
            },
        );
    }
    Ok((places, kept))
}

/// `laidOut`: the cards at the places a file gives them, spread until none of those that are not
/// `stuck` lies on another, a quarter wider at a time and four times as wide at most; those it
/// gives none in a row under them. None when it gives no place.
fn laid_out(cards: &[&Element], given: &Places, stuck: impl Fn(&Element) -> bool) -> Vec<Card> {
    let placed = |element: &Element| {
        let place = given.get(&element.object.id)?;
        Some(rect(place.at, place.size().unwrap_or(CARD)))
    };
    let mut loose: Vec<Rect> = (cards.iter())
        .filter(|one| !stuck(one))
        .filter_map(|one| placed(one))
        .collect();
    loose.sort_by(|a, b| a.x.total_cmp(&b.x));
    let mut k = 1.0;
    while k < 4.0 && !are_clear(&loose, k) {
        k += 0.25;
    }
    let mut laid: Vec<Card> = (cards.iter())
        .filter_map(|one| {
            let at = placed(one)?;
            let far = Point {
                x: at.x * k,
                y: at.y * k,
            };
            Some(Card {
                id: one.object.id.clone(),
                at: rect(far, at.size()),
            })
        })
        .collect();
    if laid.is_empty() {
        return laid;
    }
    let left = least(laid.iter().map(|card| card.at.x));
    let under = greatest(laid.iter().map(|card| card.at.y + card.at.height)) + 2.0 * CARD_GAP;
    let rest = cards.iter().filter(|one| placed(one).is_none());
    laid.extend(rest.enumerate().map(|(i, one)| {
        let at = Point {
            x: left + i as f64 * (CARD.width + CARD_GAP),
            y: under,
        };
        Card {
            id: one.object.id.clone(),
            at: rect(at, CARD),
        }
    }));
    laid
}

/// `clear` of `laidOut`: whether no card, sorted from left to right, lies on another, or closer
/// than the gap, `k` times as far apart.
fn are_clear(cards: &[Rect], k: f64) -> bool {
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

pub(super) fn rect(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

/// Where the `i`th card stands that nothing arranges, four in a row.
pub(super) fn in_the_grid(i: usize) -> Point {
    Point {
        x: (i % 4) as f64 * (CARD.width + 100.0),
        y: (i / 4) as f64 * (CARD.height + 60.0),
    }
}

/// Cards arranged by the layout engine, four in a row where it refuses: the file still comes in.
pub(super) fn by_the_engine(cards: Vec<Card>, links: &[Link]) -> Result<Vec<Card>, Fault> {
    match super::arrange::engine_arrange(&cards, links, false) {
        Ok(laid) => Ok(laid),
        Err(Failed::Beyond(why)) => Err(Fault::Unported(why)),
        Err(Failed::Said(_)) => Ok((cards.into_iter().enumerate())
            .map(|(i, card)| Card {
                at: rect(in_the_grid(i), card.at.size()),
                id: card.id,
            })
            .collect()),
    }
}

/// `bringDiagram`: at the places given, else as the file draws it, else laid out; `inside`, where
/// the boxes inside others go, each on the view inside the one it stands in. Whether it was
/// brought: not yet where a text has no width, which the client is asked for.
pub(super) fn bring_diagram(
    session: &mut Session,
    measure: &Measure,
    at: &str,
    mut diagram: Value,
    mut given: Places,
    mut inside: Places,
) -> Result<bool, Fault> {
    if diagram.get("interaction").is_some() {
        none_inherited(&diagram)?;
        return bring_interaction(session, at, diagram).map(|()| true);
    }
    let opened = session.opened()?;
    if opened.anew {
        // The reference compares the workspace before and after it lays the file out, and one that
        // opening the view completes is another object each time (a bug of it, kept as it is).
        return refused("The diagram changed meanwhile. Import it again.");
    }
    let elements = elements_of(&diagram)?;
    // A file that draws its boxes comes in as it is drawn, unless it is placed already. The layout
    // is the file's, not the workspace's.
    let layout = diagram
        .as_object_mut()
        .and_then(|diagram| diagram.shift_remove("layout"));
    let drawing = layout.filter(|_| given.is_empty() && inside.is_empty());
    if let Some(layout) = &drawing {
        let boxes = places_of(layout.get("boxes"));
        inside = places_inside(&elements, &boxes);
        given = (elements.iter())
            .filter(|one| one.object.parent.is_none())
            .filter_map(|one| Some((one.object.id.clone(), *boxes.get(&one.object.id)?)))
            .collect();
    }
    let drawing = drawing.is_some();
    // What comes onto this diagram: the boxes that stand inside no other of the file. A port stands
    // on its box: where the file has it, else the model puts it on the side its lines go to.
    let on_diagram = || elements.iter().filter(|one| one.object.parent.is_none());
    let on_box = |one: &Element| one.attached_to.is_some() && one.is_port();
    let placed = |one: &Element| given.contains_key(&one.object.id);
    let (notes, others): (Vec<&Element>, Vec<&Element>) = on_diagram().partition(|e| e.is_note());
    let mut cards: Vec<&Element> = (others.iter().copied())
        .filter(|one| !on_box(one) || placed(one))
        .collect();
    let in_file: HashSet<&str> = cards.iter().map(|one| one.object.id.as_str()).collect();
    let (sized, kept) = sized_by_file(cards.iter().copied(), &given, measure)?;
    // A note the file places goes where it is, with the cards. It is no reason to spread them, nor
    // is what is stuck on another or kept as drawn, nor anything of a drawing.
    cards.extend(notes.iter().filter(|one| placed(one)));
    let mut laid = laid_out(&cards, &sized, |one| {
        drawing || one.attached_to.is_some() || one.is_note() || one.drawn
    });
    let by_file = !laid.is_empty();
    if !by_file {
        // No note is among them: one the file places would have been laid out.
        laid = (cards.iter().enumerate())
            .map(|(i, one)| Card {
                id: one.object.id.clone(),
                at: rect(in_the_grid(i), CARD),
            })
            .collect();
        if laid.len() > 1 {
            // A line to a port that comes after is one to its box.
            let box_of_port: HashMap<&str, &str> = (others.iter())
                .filter(|one| on_box(one) && !in_file.contains(one.object.id.as_str()))
                .filter_map(|one| Some((one.object.id.as_str(), one.attached_to.as_deref()?)))
                .collect();
            let ends = |id: String| box_of_port.get(id.as_str()).map_or(id, |on| on.to_string());
            let lines =
                crate::imported::imported_lines(&opened.workspace, &opened.view_id, &diagram)?;
            let (mut links, mut had) = (Vec::new(), HashSet::new());
            for (from, to, label) in lines {
                let (from, to) = (ends(from), ends(to));
                let here = in_file.contains(from.as_str()) && in_file.contains(to.as_str());
                if !here || from == to || !had.insert((from.clone(), to.clone())) {
                    continue;
                }
                let label = label.filter(|label| !label.is_empty());
                let label = label.map(|label| {
                    let width = measure.width(Role::Label, &label);
                    crate::scene::label_box(width)
                });
                links.push(Link { from, to, label });
            }
            if !measure.needs().is_empty() {
                return Ok(false);
            }
            laid = by_the_engine(laid, &links)?;
            for card in &mut laid {
                card.at = rect(card.at.at(), CARD);
            }
        }
    }
    if !measure.needs().is_empty() {
        return Ok(false);
    }
    let view = opened.view();
    let staying: Vec<Rect> = (view.positions.iter())
        .map(|(id, place)| rect(*place, card_size(view, id)))
        .collect();
    let places = on_the_view(laid, &staying, &notes, by_file.then_some(&given));
    let mut event = json!({
        "type": "diagramImported",
        "view": opened.view_id,
        "diagram": diagram,
        "places": places.into_iter().map(|card| {
            let mut place = Place::sized(&card.at);
            // A card the file gives a size keeps it.
            if !kept.contains(&card.id) {
                (place.width, place.height) = (None, None);
            }
            (card.id, place.json())
        }).collect::<Map<_, _>>(),
    });
    if !inside.is_empty() {
        event["inside"] = Value::Object(places_json(&inside));
    }
    if drawing {
        event["asDrawn"] = json!(true);
    }
    if !session.commit(&event, at)? {
        return refused(
            "Nothing of this diagram fits here: its containers or components need a system or container to live in. Open the diagram inside one, or frame them in the file.",
        );
    }
    Ok(true)
}

/// The cards laid out as one block right of those that stand on the view, on the first free place,
/// and the sticky notes the file has no place for: one stuck on a card over its top right corner,
/// a loose one in a row under the cards, clear of them. `given`: where the file places its notes.
fn on_the_view(
    mut laid: Vec<Card>,
    staying: &[Rect],
    notes: &[&Element],
    given: Option<&Places>,
) -> Vec<Card> {
    let start = if staying.is_empty() {
        START
    } else {
        Point {
            x: greatest(staying.iter().map(|at| at.x + at.width)) + 4.0 * CARD_GAP,
            y: least(staying.iter().map(|at| at.y)),
        }
    };
    if !laid.is_empty() {
        let left = least(laid.iter().map(|card| card.at.x));
        let top = least(laid.iter().map(|card| card.at.y));
        for card in &mut laid {
            card.at.x = card.at.x - left + start.x;
            card.at.y = card.at.y - top + start.y;
        }
    }
    let block: Vec<Rect> = laid.iter().map(|card| card.at).collect();
    let by = place_block(&block, staying).unwrap_or_default();
    let mut cards: Vec<Card> = laid.iter().map(|card| card.by(by)).collect();
    let (from, under) = if cards.is_empty() {
        (start.x, start.y)
    } else {
        let bottom = greatest(cards.iter().map(|card| card.at.y + card.at.height));
        (
            least(cards.iter().map(|card| card.at.x)),
            bottom + 2.0 * CARD_GAP,
        )
    };
    let by_id: HashMap<&str, Rect> = (cards.iter())
        .map(|card| (card.id.as_str(), card.at))
        .collect();
    let (mut on_cards, mut loose) = (Vec::new(), Vec::new());
    for note in notes {
        let id = &note.object.id;
        if given.is_some_and(|given| given.contains_key(id)) {
            continue;
        }
        let on = note.attached_to.as_deref().and_then(|on| by_id.get(on));
        let (list, at) = match on {
            Some(on) => (
                &mut on_cards,
                Point {
                    x: on.x + on.width - STICKY_NOTE.width / 2.0,
                    y: on.y - STICKY_NOTE.height / 2.0,
                },
            ),
            None => {
                let x = from + loose.len() as f64 * (STICKY_NOTE.width + CARD_GAP);
                (&mut loose, Point { x, y: under })
            }
        };
        list.push(Card {
            id: id.clone(),
            at: rect(at, STICKY_NOTE),
        });
    }
    let taken = cards
        .iter()
        .map(|card| card.at)
        .chain(staying.iter().copied());
    let loose = clear_of_cards(taken.collect(), &loose);
    cards.append(&mut on_cards);
    cards.extend(loose);
    cards
}

/// `bringInteraction`: a sequence diagram read from a file (J107): into the one that is open, else
/// into one of its own beside the open view, which opens (#42).
fn bring_interaction(session: &mut Session, at: &str, diagram: Value) -> Result<(), Fault> {
    let opened = session.opened()?;
    let view = opened.view();
    let before: HashSet<&str> = (opened.workspace.views.iter())
        .map(|view| view.id.as_str())
        .collect();
    // The notation the file is drawn in (`importedInteractionNotation`): into a view of it.
    let drawn_in = (diagram.get("notation").and_then(Value::as_str))
        .filter(|notation| matches!(*notation, "umlTiming" | "umlCommunication"))
        .unwrap_or("umlSequence");
    let into = interaction_notation(view) == Some(drawn_in);
    let event = json!({ "type": "diagramImported", "view": opened.view_id, "diagram": diagram });
    if !session.commit(&event, at)? {
        return refused("Nothing of this sequence diagram could be brought here.");
    }
    if into {
        return Ok(());
    }
    let now = session.opened()?.workspace;
    let made = (now.views.iter())
        .find(|view| !before.contains(view.id.as_str()) && view.interaction.is_some());
    if let Some(made) = made {
        session.view = made.id.clone();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::arrange::engine_arrange;
    use super::*;

    /// The engine is not known to refuse cards of whole sizes, which most are: so it is asked here.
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
